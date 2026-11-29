# Refactor brief 3: Nested child DTO redesign

Grill me on this plan. Stress-test the replace semantics, the error reporting, the validation flow and the migration order before I build it.

## Background

- NestJS + TypeORM + PostgreSQL bakery app with a base-class hierarchy (`src/common/base/`, see its `CLAUDE.md`): `ServiceBase`, `ControllerBase`, `ValidatorBase`, `ChangeDetectorBase`, `ComposerBase`, `BuilderBase`, with placeholder types on `EntityBase`.
- Parents write their children through nested arrays in their own create/update DTOs. This has always felt bad and over-complicated.
- Multi-tenancy is being removed (brief 1), so `tenantId` no longer needs to flow through children.
- Not in production; the frontend hasn't been built against these shapes yet.

## Parent → child pairs (9 composers)

- Order → OrderMenuItem → OrderContainerItem (two levels); Order → RecurringOrderSchedule (single child, nullable)
- MenuItem → MenuItemContainerItem
- Recipe → RecipeIngredient
- RecipeCategory → RecipeSubCategory (sub-category also has standalone CRUD)
- InventoryItem → InventoryItemSize (also composed from inventory-areas count DTOs)
- InventoryArea → InventoryAreaItem
- Template → TemplateMenuItem

## Current state: what each nested child carries

- **4 DTOs** (18 `nested-*.dto.ts` files in total): `CreateX`, `UpdateX`, `NestedCreateX` (extends `NestedCreateDto` with `createId: string`), `NestedUpdateX` (extends `NestedUpdateDto` with `id: number`). The order-menu-item set is about 90% duplicated fields.
- A `@Transform` on every parent array that sorts items into the create or update class by checking for `createId`, plus hand-written swagger `oneOf` + `@ApiExtraModels`.
- Placeholder types `NestedEntityBase.__NcDto/__NuDto` (`entity.base.ts`), `NestedValidatorBase`, `NestedResolver` interface, `ResolverContext` (`Record<string, number | undefined>` carrying parent id / tenantId / locationId).
- `ComposerBase` (`composer.base.ts`): `composeNestedEntity`/`composeManyNestedEntity` dispatch on `'createId' in dto`, call `resolveCreateDto(nestedDto, context)` to build a full create DTO, and throw if an `id` isn't one of the passed-in existing children.
- Validators: `resolveIdentity(dto)` builds a per-entity identity interface (31 identity files) using `instanceof` checks across all 4 DTO classes, then `validateIdentity`. Parents call `helper.enforceNestedOwnership(items, id, childRepo, '<parentRelation>', tenantId, '<field>', errorMap)` and `childValidator.validateNestedIdentity(field, identity, errorMap)`; errors are keyed by `id`/`createId`.
- Child create DTOs include `parentXId`, `tenantId` and `locationId`, documented as "populated internally, not client-supplied" but decorated `@IsNotEmpty`.
- **Standalone child writes are mostly dead:** `POST`/`PUT` on `OrderMenuItemController`, `RecipeIngredientController` and `MenuItemContainerItemController` are commented out; `InventoryItemSizeController.create/update` throw "Endpoint not available". Child `DELETE` routes are still live. `RecipeSubCategory` is the exception, with real standalone CRUD.
- Change detectors diff nested arrays (e.g. `order.change-detector.ts`, `menu-item.change-detector.ts`); `getUpdateDiffRelations()` must preload children.

## Three different ways missing children get deleted

- **Orders, MenuItem, OrderMenuItem → container items:** compose, then compute `keptIds` from the DTO and `manager.remove` the rest (`order.service.ts` ~L225–250, `order-menu-item.composer.ts` ~L90–110).
- **Recipes:** delete ids missing from the DTO up front with `manager.delete(RecipeIngredient, { id: In(...) })`, then compose the remainder (`recipe.service.ts` ~L165–185).
- **InventoryItem:** relies on TypeORM's automatic orphan deletion (`orphanedRowAction: 'delete'`) when `entity.sizes` is reassigned. **Bug:** guarded by `if (dto.sizes?.length)` (`inventory-item.service.ts:93`), so **`sizes: []` never clears the sizes**.
- `orphanedRowAction: 'delete'` is set on 9 child relations, so some paths delete twice in different ways.

## Proposed design

1. **One child DTO per child**, used only inside the parent's array: `XItemDto { id?: number; ...fields }`.
   - No `id` → create. An `id` → update; it must be a current child of this parent (`REFERENCE_NOT_FOUND` / `INVALID_REFERENCE` as today). An `id` on a parent create is invalid.
   - **The array is the full set:** an existing child left out of the array is deleted. One rule, documented once. Omitting the array (`undefined`) leaves children untouched; `[]` deletes all.
2. **Drop `createId`.** Validation errors are keyed by **array index** (`orderedItems[2].quantity`), the usual convention; the frontend already knows each row's position.
3. **Replace `ComposerBase` + the three delete styles with one helper**, roughly:
   ```ts
   syncChildren(manager, existing: Child[], incoming: ItemDto[], {
     create: (dto) => Child,           // built with the parent reference, not saved separately
     update: (child, dto) => void,
   }): Child[]                         // deletes the missing ones the same way everywhere
   ```
   Used in all 9 places, so deletion and ordering behave the same everywhere.
4. **Children get their parent's location** (and business, if relevant) inside the helper or the create callback, never from DTO fields.
5. **Delete:** standalone child `Create`/`Update` DTOs and child service create/update paths (except `RecipeSubCategory`, if its standalone CRUD stays), `NestedCreateDto`, `NestedUpdateDto`, `NestedEntityBase`, `NestedValidatorBase`, `NestedResolver`, `ResolverContext`, the `@Transform` discriminators and the `oneOf` swagger.
6. **Child `DELETE` routes:** keep only where the frontend really needs them; otherwise the parent PUT is the only write path.

## Open questions to grill on

- **Full-replacement PUT vs. PATCH semantics.** Parents use `ServiceBase.update` with partial DTOs (`undefined` = unchanged) at the top level. Is "array present = full set" consistent enough with that, or confusing?
- **Index-based errors:** how does `ValidationErrorMap` / the `VALIDATION_ERROR` tree shape change (today children are `addChild(field, map)` keyed by id or createId)? Does the frontend need a stable per-row key for anything else (e.g. React keys for unsaved rows; the frontend can generate those itself)?
- **Two-level nesting** (order → order items → container items): does `syncChildren` compose recursively cleanly? Who loads grandchildren for the update path?
- **Single nullable child** (`Order.recurrenceSchedule`): same helper, or a separate tiny rule (`null` = delete, object with/without id)?
- **Change detectors:** do they simplify with the single DTO (no create/update split)? Keep the whole-array-patch-on-any-change behaviour?
- **Validators:** keep `resolveIdentity` + identity interfaces, or validate the DTO directly with pre-loaded lookups (see brief 4)? Do this in the same pass or later?
- **`InventoryItemSize` composed from inventory-area counts** (create a size on the fly while counting): how does that path work without a composer? It also invalidates two caches manually.
- **Square ingest and line conversion** write order items through `OrderService` as system writers, and `lineMap` holds Square-derived item ids. Does index-keyed, full-set replacement interact badly with Square-owned items (`OrderValidator` rejects staff changes to them; they must survive a staff PUT that echoes them)?
- **Revision history:** order snapshots and change logs (`change-log-builder.ts`) count added/removed children by id. Any impact?
- **Rollout order:** pilot on `InventoryItem` → sizes (simplest, fixes the `[]` bug), then Recipe, MenuItem, Template, InventoryArea, RecipeCategory, and Order last (Square ownership + recurrence). Is that the right order? Can the old and new styles coexist during the migration?
- **Swagger/types:** regenerate `swagger.json` and the frontend `api-types.ts` once at the end.

## Related briefs

- Easier after brief 1 (no `tenantId` through children).
- Brief 4 covers the builders and the validator identity layer.
