# immich-shared-library

A privately hosted fork of [Immich](https://github.com/immich-app/immich) with an Apple-Photos-style **Shared Library** for two people and [better city names in Germany](#city-names-in-germany). The feature plan is in [`SHARED_LIBRARY_PLAN.md`](SHARED_LIBRARY_PLAN.md).

The fork never sends pull requests, issues or discussions to `immich-app/immich`.

## Branches and remotes

| Name | Purpose |
|---|---|
| `origin` | `ffflorian/immich-shared-library` (this fork) |
| `upstream` | `immich-app/immich`, fetch only (push is disabled locally) |
| `shared-library` | The feature branch and the repo's **default branch**, based on an upstream **release tag** (currently `v4.0.1`) |
| `main` | Left as it was when forked; not used for releases |

Never base the fork on upstream `main`. A build from `main` migrates the database to an unreleased version, and switching back to a stable upstream release would no longer be possible.

## Updating to a new upstream release

1. `git fetch upstream tag vX.Y.Z --no-tags`
2. On a branch off `shared-library`, merge `vX.Y.Z` (`git merge --no-ff vX.Y.Z`) and open a pull request into `shared-library`. Don't rebase: rewritten history can't be merged through a pull request.
3. Check the ownership checks in `server/src/utils/access.ts` and the owner-scoped queries for new places that need the Shared Library scope.
4. Merge the pull request once CI is green. CI then publishes the new image.

The image's base version must be equal to or older than the version running in production, never newer.

## Images

The fork has no release tags. Every push to `shared-library` (and every manual run) runs `.github/workflows/fork-shared-library.yml`, which runs the tests, then builds `server/Dockerfile` for `linux/amd64` and pushes `ghcr.io/ffflorian/immich-server:v<version>-shared-library-<commit>` (e.g. `v4.0.1-shared-library-1a2b3c4`), where `<version>` is the upstream base version from `server/package.json`. Old images can be deleted from the package settings on GitHub.

## Hosting

Only the server image differs from upstream. Postgres, Redis and machine learning stay on upstream images of the same version.

```yaml
immich-server:
  image: ghcr.io/ffflorian/immich-server:v4.0.1-shared-library-<commit>
```

## After installing

Do this once when you install the fork over an existing Immich server, or update from an image without the [German city names](#city-names-in-germany):

1. Start the new image. The first start takes a bit longer, because the server imports the place list again.
2. Run **Administration → Job Queues → Extract metadata → All**. Place names are saved with each photo, so existing photos keep their old names until then. New uploads get the right name automatically.

## Switching back to upstream

1. Optional, for a clean state: turn off the Shared Library in Administration → Settings → Shared Library. This removes the other person's photos from albums.
2. In `docker-compose.yml`, set `immich-server` back to `ghcr.io/immich-app/immich-server:vX.Y.Z` (the same version or later).
3. Optional: run **Extract metadata → All** to get upstream's place names back.
4. Optional cleanup:
   ```sql
   DELETE FROM asset_metadata  WHERE key = 'ffflorian.shared-library';
   DELETE FROM system_metadata WHERE key = 'ffflorian.shared-library';
   DELETE FROM asset_audit USING asset WHERE asset.id = asset_audit."assetId";
   ```

## Changes to upstream files

| File | Change |
|---|---|
| `AGENTS.md` | Fork rules (no upstream PRs, keep the database upstream-compatible) |
| `server/Dockerfile` | `BUILD_REPOSITORY` build argument (default `immich-app/immich`), so the fork's image links to the fork's source |
| `.github/workflows/fork-shared-library.yml` | New, fork-only CI and image build |
| `server/src/**/shared-library.*` | New: Shared Library service, repository, controller, DTOs and SQL helpers |
| `server/src/utils/german-districts.ts`, `server/src/repositories/{map,search}.repository.ts` | Photos taken in a German city district get the name of the city instead of a nearer neighbouring town (e.g. Marzahn → Berlin) |
| `server/src/services/metadata.service.ts` | Metadata extraction skips face regions it can't read instead of failing |
| `server/src/utils/access.ts`, `server/src/repositories/access.repository.ts` | Shared Library access for viewing, editing, albums and faces |
| `server/src/repositories/{asset,search,map,trash}.repository.ts`, `server/src/utils/database.ts` | Owner-scoped queries also include the other member's shared assets |
| `server/src/services/{asset,trash,stack,search,timeline,base}.service.ts` | Trash rules, owner-only changes, owner notifications, `isShared` in responses |
| `server/src/dtos/{asset-response,time-bucket}.dto.ts` | Optional `isShared` field and `library` timeline filter |
| `server/src/repositories/{sync,session}.repository.ts`, `server/src/services/{sync,partner}.service.ts` | The other member's shared photos are synced to the official mobile app as partner photos |
| `server/src/enum.ts`, `server/src/types.ts`, `server/src/constants.ts` | System metadata key `ffflorian.shared-library` and the API tag |
| `web/src/lib/managers/shared-library-manager.svelte.ts` | New: Shared Library status and permission rules for the web |
| `web/src/routes/admin/system-settings/SharedLibrarySettings.svelte` | New: admin section to pick the two members or turn it off |
| `web/src/lib/services/asset.service.ts`, `web/src/lib/managers/asset-multi-select-manager.svelte.ts`, `web/src/lib/utils/asset-utils.ts` | Editing shared assets, move actions, trash rules |
| `web/src/lib/components/assets/thumbnail/Thumbnail.svelte`, `web/src/lib/components/asset-viewer/*` | Shared Library badge, "Shared by" info, edit and delete rules in the viewer |
| `web/src/routes/(user)/{photos,search,map,recently-added,albums}/…` | Selection actions for shared assets; library switcher on the photos page |
| `i18n/en.json` | New strings (other locales fall back to English) |

## City names in Germany

Immich names a photo's place after the nearest GeoNames point and skips city districts. Berlin has a single point in its centre, so photos from its outskirts were named after towns in Brandenburg.

- The fork also imports German districts, under the name of the city with the same municipality code. Districts without such a city are still skipped.
- District rows use the negative GeoNames ID in `geodata_places`, so the place search can leave them out. There is no schema change.
- The stored import date has the suffix `(german-districts)`. It makes the fork import the data once, and makes upstream import its own data again after switching back.
- Existing photos need a one-time metadata extraction, see [After installing](#after-installing).
- The nearest point still decides, not the city border, so photos taken right at the city limits can be wrong.

## Known flaky upstream tests

These upstream medium tests sometimes fail because of row-ordering races; rerun the CI job:

- `server/test/medium/specs/sync/sync-album-user.spec.ts` ("should detect and sync a new shared user")
- `server/test/medium/specs/repositories/person-user.repository.spec.ts` ("should not create a person when only the role changes")

## Upstream workflows

Upstream's workflow files stay in the repo unchanged, so upstream merges don't conflict. All of them are **disabled** in the GitHub Actions settings; only "Fork - Shared Library" is active.

After merging a new upstream release, check for new upstream workflows and disable them too:

```sh
gh api repos/ffflorian/immich-shared-library/actions/workflows \
  --jq '.workflows[] | select(.state == "active") | .path'
gh workflow disable <name> -R ffflorian/immich-shared-library
```

Most upstream workflows fail without Immich's secrets. Some `pull_request_target` workflows (such as `auto-close.yml`) would act on the fork's pull requests.
