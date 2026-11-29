---
module: src/modules/revision-history
last_reviewed: 2026-10-29
---

## Overview

This module provides a **generic revision-history table** (`RevisionHistory`, `entities/revision-history.entity.ts`) and service used by aggregate-root services in other domains (currently `OrderService`, `MenuItemService` — see `src/modules/revision-history/constants/revision-entity-type.ts`) to append/list/retrieve versioned JSONB snapshots + change logs. It does not know about `Order` or `MenuItem` directly; callers pass an `entityType`/`entityId`/`changeLog`/`payload` and this module only deals in that generic shape.

Three services divide responsibilities:

- **`RevisionHistoryService`** (`revision-history.service.ts`) — DB access and mapping to API DTOs. `appendRevision(manager, { entityType, entityId, changeLog, payload })` looks up the current max `revisionNumber` for that `(entityType, entityId)` pair, increments it, and saves a new row via the caller-supplied `EntityManager` (so it participates in the caller's transaction). `listRevisions`/`getRevisionOrThrow`/`getRevisionRow` read them back. This service does not decide retention.
- **`RevisionHistoryPrunerService`** (`services/revision-history-pruner.service.ts`) — nightly cron (`@Cron('0 3 * * *')`) that deletes old rows per policy. Exposed via `runOnce()` for tests/manual runs.
- **`RevisionHistoryRetentionPolicyService`** (`services/revision-history-retention-policy.service.ts`) — reads global env-var defaults plus optional per-entity-type overrides and returns an effective `RevisionHistoryRetentionPolicy`.

`change-log-builder.ts` builds the persisted, versioned `changeLog` JSON: `buildCreatedChangeLog`, `buildSnapshotUpdatedChangeLog(diffSnapshots(before, after), snapshotVersion, actor)`, `buildRevertedChangeLog`, and `persistedChangeLogToDto` for reads. An empty diff writes no revision (an echoed PUT). An echoed PUT still bumps the root's `version`, and a revert (`MenuItemService.revertToRevision`) bumps it through `ServiceBase.bumpVersion`, so a PUT carrying the pre-revert version is a 409. `revision-actor.util.ts`'s `getRevisionActor` derives the `ActorDto` from `RequestContextService`: `{ type: 'square_webhook' }` when the context has `revisionActorType: 'square_webhook'`, else `{ type: 'user', id }` when `userId` is set, else `{ type: 'system' }`.

## Enforced Patterns

- **`RevisionHistoryService` is mocked by default in every domain's `*-testing.module.ts`** (per the root `CLAUDE.md` testing conventions) — pass `mockRevisionHistory: false` to exercise the real table in a spec.
- **Change logs come from snapshot diffs, never from request DTOs.** `diffSnapshots` (`utils/snapshot-diff.ts`) compares scalars by value, gives arrays of objects with an `id` added/removed/updated counts and arrays of ids added/removed counts; `buildSnapshotUpdatedChangeLog` maps them to `scalar`/`reference`/`aggregate` entries tied to `snapshotVersion`. A top-level `version` key is never compared (optimistic version bumps never make a diff non-empty).
- **`changeLog` rows are versioned (`CHANGE_LOG_SCHEMA_VERSION`) and validated at read time** — `persistedChangeLogToDto` throws rather than trusting old/foreign-shaped JSONB blindly (missing `schemaVersion`/`kind`/`occurredAt`, or an unrecognized `changes[].op`, is a hard error, not a best-effort parse). Changing the persisted change-log shape requires bumping `CHANGE_LOG_SCHEMA_VERSION` and updating `persistedChangeLogToDto` together.
- **To add a new tracked entity type**, add it to `REVISION_ENTITY_TYPES` in `constants/revision-entity-type.ts` and call `RevisionHistoryService.appendRevision` inside the domain service's `afterCreateInTransaction`/`afterUpdateInTransaction` hooks (see `src/common/base/CLAUDE.md`) — there is no other registration point, and `RevisionHistoryPrunerService.runOnce` iterates `REVISION_ENTITY_TYPES_ARRAY` directly so a newly added type is automatically included in pruning.
- **Pruning is off by the write path entirely** — `appendRevision` never deletes anything; deletion only happens via `RevisionHistoryPrunerService`'s nightly cron (or manual `runOnce()`), and only when enabled.
- **`RevisionHistory` has no `locationId` column, by design — this is a resolved decision, not an open question.** `RevisionHistoryService` deliberately stays generic and is looked up purely by `(entityType, entityId[, revisionNumber])`, with no location filter of its own. This is safe **only** because every call site resolves the owning entity through its domain service's `findOne(id)` first (for location-scoped entities, `LocationScopedServiceBase.findOne` throws `NotFoundException` on an unauthorized location) — see `MenuItemController.listMenuItemRevisions`/`getMenuItemRevision`, `OrderController.listOrderRevisions`/`getOrderRevision`, and `MenuItemService.revertToRevision`/`OrderService.revertToRevision`. **Any new caller of `listRevisions`/`getRevisionOrThrow`/`getRevisionRow`/`appendRevision` must call the owning service's `findOne(entityId)` first**, or it reintroduces a cross-location read. If a future caller can't guarantee that (e.g. an admin "list all revisions" endpoint), a denormalized `locationId` threaded through those four methods becomes necessary.
- **Revision 1 is always retained and never counts toward the per-entity revision cap.** A row is eligible for deletion only when it is *both* older than `minAgeDays` *and* outside the newest `maxRevisionsExcludingCreate` window (computed ignoring revision 1) — `pruneEntityType` computes `keepFrom = max(2, headRev - maxRevisionsExcludingCreate + 1)` and only deletes rows with `revisionNumber < keepFrom` and `createdAt < cutoff`.
- **Pruning config, global env vars (with defaults):**
  - `REVISION_HISTORY_PRUNE_ENABLED` (default `false`) — enables the cron job.
  - `REVISION_HISTORY_PRUNE_DRY_RUN` (default `true`) — when `true`, nothing is deleted; the job only logs what it would delete.
  - `REVISION_HISTORY_PRUNE_BATCH_LIMIT` (default `5000`) — max rows deleted per run.
  - `REVISION_HISTORY_MAX_REVISIONS` (default `10`) — max revisions kept per entity instance, excluding revision 1.
  - `REVISION_HISTORY_MIN_AGE_DAYS` (default `30`) — minimum age in days before a revision can be deleted.
  - Per-entity overrides: `REVISION_HISTORY_<ENTITY>_MAX_REVISIONS` / `REVISION_HISTORY_<ENTITY>_MIN_AGE_DAYS`, where `<ENTITY>` is the uppercased `entityType` (e.g. `ORDER`, `MENU_ITEM`).
  - Rollout suggestion: deploy with `PRUNE_ENABLED=true` and `PRUNE_DRY_RUN=true`, observe logs for a few runs, then flip `PRUNE_DRY_RUN=false`.

## Gotchas
