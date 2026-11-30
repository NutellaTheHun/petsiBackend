---
module: src/modules/templates
last_reviewed: 2026-07-04
---

## Overview

This module manages **Templates** used to print baking-list forms. A `Template` (`entities/template.entity.ts`) is a named form (e.g. "Summer Pies") that owns an ordered list of `TemplateMenuItem` rows (`entities/template-menu-item.entity.ts`), each referencing a `MenuItem` from the `menu-items` module via `menuItem`, plus a `displayName` (label printed on the form) and a `tablePosIndex` (1-based row order, enforced `>= 1` at the DB level via `@Check`). `TemplateMenuItem.parentTemplate` cascades on delete (`onDelete: 'CASCADE'`, `orphanedRowAction: 'disable'`) so removing a `Template` removes its rows.

Per business logic (see entity doc comment), a template represents either pie or pastry products — this is a business convention, not something enforced in code here.

`TemplateService` extends `ServiceBase`; `TemplateMenuItemService` extends `ReadServiceBase` and `TemplateMenuItemController` extends `ReadControllerBase` (uncached).

## Enforced Patterns

- **Template items are written only through the template** (`POST /templates`, `PUT /templates/:id`), using the parent → child contract in `src/common/base/CLAUDE.md`. `/template-menu-items` is read-only and uncached; POST, PUT and DELETE there return 404.
- **`templateMenuItems` is a full set of `TemplateMenuItemRowDto` rows**, synced by `TemplateService` with `syncChildren` and `buildTemplateMenuItem`/`applyTemplateMenuItemFields` (`utils/template-menu-item-row.ts`). The array is required; `[]` deletes all of them.
- **Validation lives in `TemplateValidator` plus `validateTemplateMenuItemRow`**: template name unique per business; per row, the menu item must be in the template's business (`REFERENCE_NOT_FOUND`), `displayName` must be unique among the business's template items, not counting this template's own stored rows (`ALREADY_EXISTS`), and `tablePosIndex` must be positive (`OUT_OF_RANGE`); a row `id` gets `INCONSISTENT_STATE` on create or `INVALID_REFERENCE` if foreign; duplicate menu item, position or display name is `DUPLICATE_ITEMS` with `indexes`.
- **There are no change detectors**; `getUpdateDiffRelations()` is `['templateMenuItems']`.
- **`Template` belongs to a business; `TemplateMenuItem` takes its parent's.** `Template` has a non-null `businessId` (restrict FK) and `@Unique(['businessId', 'name'])`. One `TemplateDto` serves POST and PUT: `businessId` required on both (an echo passes, a change is `IMMUTABLE_FIELD` via `helper.enforceBusinessScope`), `version` required on PUT. `templateToDto` builds full requests (load `templateMenuItems.menuItem`). `TemplateMenuItem` has no business column.
- **Same-business edge: template item → menu item.** Checked per row by `validateTemplateMenuItemRow` with the template's business (a foreign menu item is `REFERENCE_NOT_FOUND`, like a missing one). That a template is only used at locations of its own business is an operational edge checked by the orders module.
- **`TemplateTestingUtil` seeds into `MenuItemTestingUtil`'s fixture business** (`getDefaultBusinessId()` delegates to it), so fixture templates and the fixture menu items they reference share a business. `seedTemplates`/`seedTemplateMenuItems(P, businessId?)` pass the business through to `seedItems`. Specs that test partitioning seed their own business (and a second one for edge tests) with `seedBusiness` and pass its id.

## Gotchas
