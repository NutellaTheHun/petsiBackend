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
- **Validation lives in `TemplateValidator` plus `validateTemplateMenuItemRow`**: template name unique across the table; per row, the menu item must exist (`REFERENCE_NOT_FOUND`; menu items are global), `displayName` must be unique among every other template's items (`ALREADY_EXISTS`), and `tablePosIndex` must be positive (`OUT_OF_RANGE`); a row `id` gets `INCONSISTENT_STATE` on create or `INVALID_REFERENCE` if foreign; duplicate menu item, position or display name is `DUPLICATE_ITEMS` with `indexes`.
- **There are no change detectors**; `getUpdateDiffRelations()` is `['templateMenuItems']`.
- **Templates are global.** `@Unique(['name'])`, no business column. One `TemplateDto` serves POST and PUT, with `version` required on PUT. `templateToDto` builds full requests (load `templateMenuItems.menuItem`).
- **`TemplateTestingUtil.seedTemplates(P)` / `seedTemplateMenuItems(P)`** seed `P`-prefixed templates. The menu items come from `seedItems(P)`. Neither registers cleanup.

## Gotchas
