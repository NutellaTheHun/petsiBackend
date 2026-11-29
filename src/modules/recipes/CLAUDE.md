---
module: src/modules/recipes
last_reviewed: 2026-07-04
---

## Overview

Manages recipes and their supporting taxonomy: `Recipe`, `RecipeCategory`, `RecipeSubCategory`, and `RecipeIngredient`.

- A `Recipe` holds a list of `RecipeIngredient`s plus yield/serving/pricing details (`batchResultQuantity`/`batchResultUnit`, `servingSizeQuantity`/`servingSizeUnit`, `salesPrice`). It optionally has a 1:1 link to a `MenuItem` (`producedMenuItem`) it produces, and optionally belongs to a `RecipeCategory` and `RecipeSubCategory`.
- A `Recipe` can itself be used as an ingredient in another recipe when `isIngredient` is true (e.g. "Apple Mix" is a sub-recipe used inside "Classic Apple Pie").
- `RecipeIngredient` is the join entity for a recipe's ingredient list: each row references either an `InventoryItem` (e.g. "flour") or another `Recipe` (a sub-recipe), never both, plus a `quantity`/`unit`.
- `RecipeCategory` (e.g. "Pie") owns a list of `RecipeSubCategory` (e.g. "Sweet Pie", "Savory Pie"); `Recipe.subCategory` must belong to `Recipe.category`.
- `RecipeSubCategory` is a child of `RecipeCategory`, written only through the category's `subCategories` array; its service/controller are read-only (list and get, uncached).
- Depends on `inventory-items` (ingredient source) and `menu-items` (produced output) modules.

## Enforced Patterns

- **`ingredients` is a full set of `RecipeIngredientRowDto` rows** (optional `id`, at most one of `ingredientInventoryItemId`/`ingredientRecipeId`, required `quantity`/`unit`). `RecipeService` syncs it with `syncChildren`: no `id` creates, `id` updates that ingredient, missing ones are deleted, `[]` deletes all, omitted leaves them alone.
- **Ingredient rows are validated by `validateRecipeIngredientRow`** (`utils/recipe-ingredient-row.ts`), called by `RecipeValidator` per row in incoming order and keyed by index: exactly one source (`INCONSISTENT_STATE`), source in the recipe's business (`REFERENCE_NOT_FOUND`), a sub-recipe must be `isIngredient` (`INVALID_REFERENCE`) and not the recipe itself (`INCONSISTENT_STATE`), positive `quantity`. `RecipeValidator` adds the `id` checks (`INCONSISTENT_STATE` on create, `INVALID_REFERENCE` for a foreign id) and `DUPLICATE_ITEMS` with `indexes` (same inventory item or sub-recipe).
- **`RecipeIngredient` is read-only outside the recipe.** `RecipeIngredientService`/`Controller` extend the read-only bases (list and get only, uncached). `RecipeService` has no change detector.
- **`subCategories` is a full set of `RecipeSubCategoryRowDto` rows** (optional `id`, required `name`). `RecipeCategoryService` syncs it with `syncChildren`; new rows take the category's business. Removing a sub-category leaves its recipes with `subCategory = null` (FK `SET NULL`, no `IN_USE` check).
- **Sub-category rows are validated by `validateRecipeSubCategoryRow`** (`utils/recipe-sub-category-row.ts`): a name equal to the category's (incoming or stored) name is `CONFLICTING_VALUES` at the row's index. `RecipeCategoryValidator` adds the `id` checks (`INCONSISTENT_STATE` on create, `INVALID_REFERENCE` for a foreign id) and `DUPLICATE_ITEMS` with `indexes` for repeated names. Names are unique only among the incoming rows; there's no lookup against stored sub-categories.
- **subCategory requires category, and must belong to it**: setting `subCategoryId` without `categoryId` is an `INVALID_REFERENCE` error; when both are set, `enforceValidSize` checks the subcategory is actually in that category's `subCategories` collection (`validators/recipe.valdiator.ts:104-117`). In `RecipeService.updateEntity`, changing `categoryId` without also specifying `subCategoryId` clears `subCategory` to null, since a stale subcategory from the old category would otherwise dangle (`services/recipe.service.ts:99-111`).
- **Yield/serving pairs are mutually required**: `batchResultQuantity`/`batchResultUnit` and `servingSizeQuantity`/`servingSizeUnit` are each enforced as all-or-nothing pairs via `enforceMutualRequired` — you can't set the quantity without the unit or vice versa (`validators/recipe.valdiator.ts:119-133`).
- **Positive-value constraints are doubled up**: `Recipe` has DB-level `@Check` constraints (`batchResultQuantity >= 1`, `servingSizeQuantity >= 1`, `salesPrice >= 0`) in the entity (`entities/recipe.entity.ts:75,113,143`) in addition to `enforcePositive` validator checks — both layers must be kept in sync if these rules change. These rules now live only in the validator (no DTO `@IsPositive`/`@Min`). Note `salesPrice` uses `enforcePositive` (> 0) while the DB check allows 0.
- **`Recipe`, `RecipeCategory` and `RecipeSubCategory` belong to a business.** Each has a non-null `businessId` (restrict FK). `Recipe` and `RecipeCategory` extend plain `ServiceBase` (constant cache scope; lists span businesses unless `?businessId=` is sent), require `businessId` on their create DTO and reject a change on update with `IMMUTABLE_FIELD`. `Recipe.name` and `RecipeCategory.name` are unique per business (`@Unique(['businessId', 'name'])` + business-scoped `enforceUnique`).
- **`RecipeIngredient` has no business column; it takes its parent recipe's.**
- **Same-business edges.** `RecipeValidator` checks `category`, `subCategory` and `producedMenuItem` in one `helper.enforceSameBusiness` call and passes the recipe's business to `validateRecipeIngredientRow`, which checks each row's `ingredientInventoryItem` and `ingredientRecipe` against it. A foreign row is `REFERENCE_NOT_FOUND`, like a missing one; the `isIngredient` check only runs on a same-business sub-recipe. A foreign sub-category under the recipe's own category also gets `INVALID_REFERENCE` from `enforceValidSize`.
- **A sub-category's business is its parent category's.** A sub-category has a `businessId` column but no DTO field for it; `buildRecipeSubCategory` stamps the category's business.
- **`RecipeTestUtil` seeds everything into one business.** `seedCategories`/`seedSubCategories`/`seedRecipes`/`seedInventoryItems`/`seedIngredients(P, businessId?)` default to `getDefaultBusinessId()`, which is `InventoryItemTestingUtil`'s fixture business, so recipes and the inventory items they use are always in the same business. Specs that test partitioning seed their own business (and a second one for edge tests) with `seedBusiness` and pass its id.
- **Cascade/nullify rules on delete**: deleting an `InventoryItem` or a `Recipe` used as `ingredientRecipe` cascades deletion of the referencing `RecipeIngredient` rows (`onDelete: 'CASCADE'`); deleting a `MenuItem` nulls `producedMenuItem`; deleting a `RecipeCategory`/`RecipeSubCategory` nulls the recipe's `category`/`subCategory` rather than deleting the recipe (`entities/recipe.entity.ts:56,168-186`, `entities/recipe-ingredient.entity.ts:48,67`).

## Gotchas

- 2026-11-22 — An update that loaded `ingredients` without their source relations nulled every ingredient's inventory item/sub-recipe FK on save (`RecipeIngredient` initializes both to `null`, and the recipe's `cascade: true` saves the loaded children) — `RecipeService.getUpdateDiffRelations()` must keep `ingredients.ingredientInventoryItem` and `ingredients.ingredientRecipe`.
