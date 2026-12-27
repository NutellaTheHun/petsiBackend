---
module: src/modules/recipes
last_reviewed: 2026-12-15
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

- **`ingredients` is a full set of `RecipeIngredientRowDto` rows** (optional `id`, at most one of `ingredientInventoryItemId`/`ingredientRecipeId`, required `quantity`/`unit`). `RecipeService` syncs it with `syncChildren`: no `id` creates, `id` updates that ingredient, missing ones are deleted, `[]` deletes all. The array is required (missing is 400 `INVALID_REQUEST`).
- **Ingredient rows are validated by `validateRecipeIngredientRow`** (`utils/recipe-ingredient-row.ts`), called by `RecipeValidator` per row in incoming order and keyed by index: exactly one source (`INCONSISTENT_STATE`), the inventory item or sub-recipe exists (`REFERENCE_NOT_FOUND`), a sub-recipe must be `isIngredient` (`INVALID_REFERENCE`) and not the recipe itself (`INCONSISTENT_STATE`), positive `quantity`. `RecipeValidator` adds the `id` checks (`INCONSISTENT_STATE` on create, `INVALID_REFERENCE` for a foreign id) and `DUPLICATE_ITEMS` with `indexes` (same inventory item or sub-recipe).
- **`RecipeIngredient` is read-only outside the recipe.** `RecipeIngredientService`/`Controller` extend the read-only bases (list and get only, uncached). `RecipeService` has no change detector.
- **`subCategories` is a full set of `RecipeSubCategoryRowDto` rows** (optional `id`, required `name`). `RecipeCategoryService` syncs it with `syncChildren`. Removing a sub-category leaves its recipes with `subCategory = null` (FK `SET NULL`, no `IN_USE` check).
- **Sub-category rows are validated by `validateRecipeSubCategoryRow`** (`utils/recipe-sub-category-row.ts`): a name equal to the category's name (the request's) is `CONFLICTING_VALUES` at the row's index. `RecipeCategoryValidator` adds the `id` checks (`INCONSISTENT_STATE` on create, `INVALID_REFERENCE` for a foreign id) and `DUPLICATE_ITEMS` with `indexes` for repeated names. Names are unique only among the incoming rows; there's no lookup against stored sub-categories.
- **subCategory requires category, and must belong to it**: setting `subCategoryId` without `categoryId` is an `INVALID_REFERENCE` error; when both are set, `enforceValidSize` checks the subcategory is actually in that category's `subCategories` collection (`validators/recipe.valdiator.ts:104-117`). Every field is sent, so `RecipeService` applies `categoryId` and `subCategoryId` as given (the old "category change without `subCategoryId` clears it" rule is gone).
- **Yield/serving pairs are mutually required**: `batchResultQuantity`/`batchResultUnit` and `servingSizeQuantity`/`servingSizeUnit` are each enforced as all-or-nothing pairs via `enforceMutualRequired` — you can't set the quantity without the unit or vice versa (`validators/recipe.valdiator.ts:119-133`).
- **Positive-value constraints are doubled up**: `Recipe` has DB-level `@Check` constraints (`batchResultQuantity >= 1`, `servingSizeQuantity >= 1`, `salesPrice >= 0`) in the entity (`entities/recipe.entity.ts:75,113,143`) in addition to `enforcePositive` validator checks — both layers must be kept in sync if these rules change. These rules now live only in the validator (no DTO `@IsPositive`/`@Min`). Note `salesPrice` uses `enforcePositive` (> 0) while the DB check allows 0.
- **Everything here is global.** No entity in this module has a business column. `Recipe` and `RecipeCategory` extend plain `ServiceBase` (constant cache scope) and take one DTO (`RecipeDto`, `RecipeCategoryDto`) for POST and PUT with `version` required on PUT. `recipeToDto`/`recipeCategoryToDto` build full requests (load `producedMenuItem`, `category`, `subCategory`, `ingredients.*` or `subCategories`). `Recipe.name` and `RecipeCategory.name` are each unique across the table (`@Unique(['name'])` + a table-wide `enforceUnique`, `ALREADY_EXISTS` on `name`).
- **References are existence checks** (`REFERENCE_NOT_FOUND`). `RecipeValidator` checks that `category`, `subCategory` and `producedMenuItem` exist, and `validateRecipeIngredientRow` checks each row's `ingredientInventoryItem` or `ingredientRecipe`. Any recipe may use any inventory item or `isIngredient` recipe, and produce any menu item (menu items still carry a business; a recipe doesn't check it). A sub-category not under the recipe's category is `INVALID_REFERENCE` (`enforceValidSize`).
- **`RecipeTestUtil` takes no business:** `seedRecipes(P)`, `seedIngredients(P)`, `seedCategories(P)`, `seedSubCategories(P)`, `seedInventoryItems(P)`. Every name is table-wide unique, so two seeds in one spec need distinct prefixes.
- **Cascade/nullify rules on delete**: deleting an `InventoryItem` or a `Recipe` used as `ingredientRecipe` cascades deletion of the referencing `RecipeIngredient` rows (`onDelete: 'CASCADE'`); deleting a `MenuItem` nulls `producedMenuItem`; deleting a `RecipeCategory`/`RecipeSubCategory` nulls the recipe's `category`/`subCategory` rather than deleting the recipe (`entities/recipe.entity.ts:56,168-186`, `entities/recipe-ingredient.entity.ts:48,67`).

## Gotchas

- 2026-11-22 — An update that loaded `ingredients` without their source relations nulled every ingredient's inventory item/sub-recipe FK on save (`RecipeIngredient` initializes both to `null`, and the recipe's `cascade: true` saves the loaded children) — `RecipeService.getUpdateDiffRelations()` must keep `ingredients.ingredientInventoryItem` and `ingredients.ingredientRecipe`.
