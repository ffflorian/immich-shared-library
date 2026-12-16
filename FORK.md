# immich-shared-library

A privately hosted fork of [Immich](https://github.com/immich-app/immich) with an Apple-Photos-style **Shared Library** for two people. The feature plan is in [`SHARED_LIBRARY_PLAN.md`](SHARED_LIBRARY_PLAN.md).

The fork never sends pull requests, issues or discussions to `immich-app/immich`.

## Branches and remotes

| Name | Purpose |
|---|---|
| `origin` | `ffflorian/immich-shared-library` (this fork) |
| `upstream` | `immich-app/immich`, fetch only (push is disabled locally) |
| `shared-library` | The feature branch and the repo's **default branch**, based on an upstream **release tag** (currently `v3.4.3`) |
| `main` | Left as it was when forked; not used for releases |

Never base the fork on upstream `main`. A build from `main` migrates the database to an unreleased version, and switching back to a stable upstream release would no longer be possible.

## Updating to a new upstream release

1. `git fetch upstream tag vX.Y.Z --no-tags`
2. On a branch off `shared-library`, merge `vX.Y.Z` (`git merge --no-ff vX.Y.Z`) and open a pull request into `shared-library`. Don't rebase: rewritten history can't be merged through a pull request.
3. Check the ownership checks in `server/src/utils/access.ts` and the owner-scoped queries for new places that need the Shared Library scope.
4. Run the CI (push the branch), then tag a release.

The image's base version must be equal to or older than the version running in production, never newer.

## Releasing an image

1. Tag the commit on `shared-library` as `vX.Y.Z-shared-library.N`, where `vX.Y.Z` is the upstream base version from `server/package.json`, and push the tag.
2. The workflow `.github/workflows/fork-shared-library.yml` runs the tests, then builds `server/Dockerfile` for `linux/amd64` and pushes:
   - `ghcr.io/ffflorian/immich-server:vX.Y.Z-shared-library.N`
   - `ghcr.io/ffflorian/immich-server:shared-library-latest`
3. Every push to `shared-library` (and every manual run) pushes `v<version>-shared-library-<commit>` (e.g. `v3.4.3-shared-library-4d3082a`) for testing, once all tests pass. Old test images can be deleted from the package settings on GitHub.

## Hosting

Only the server image differs from upstream. Postgres, Redis and machine learning stay on upstream images of the same version.

```yaml
immich-server:
  image: ghcr.io/ffflorian/immich-server:v3.4.3-shared-library.1
```

## Switching back to upstream

1. Optional, for a clean state: turn off the Shared Library in Administration → Settings → Shared Library. This removes the other person's photos from albums.
2. In `docker-compose.yml`, set `immich-server` back to `ghcr.io/immich-app/immich-server:vX.Y.Z` (the same version or later).
3. Optional cleanup:
   ```sql
   DELETE FROM asset_metadata  WHERE key = 'ffflorian.shared-library';
   DELETE FROM system_metadata WHERE key = 'ffflorian.shared-library';
   ```

## Changes to upstream files

| File | Change |
|---|---|
| `AGENTS.md` | Fork rules (no upstream PRs, keep the database upstream-compatible) |
| `server/Dockerfile` | `BUILD_REPOSITORY` build argument (default `immich-app/immich`), so the fork's image links to the fork's source |
| `.github/workflows/fork-shared-library.yml` | New, fork-only CI and image build |
| `server/src/**/shared-library.*` | New: Shared Library service, repository, controller, DTOs and SQL helpers |
| `server/src/utils/access.ts`, `server/src/repositories/access.repository.ts` | Shared Library access for viewing, editing, albums and faces |
| `server/src/repositories/{asset,search,map,trash}.repository.ts`, `server/src/utils/database.ts` | Owner-scoped queries also include the other member's shared assets |
| `server/src/services/{asset,trash,stack,search,timeline,base}.service.ts` | Trash rules, owner-only changes, owner notifications, `isShared` in responses |
| `server/src/dtos/{asset-response,time-bucket}.dto.ts` | Optional `isShared` field and `library` timeline filter |
| `server/src/enum.ts`, `server/src/types.ts`, `server/src/constants.ts` | System metadata key `ffflorian.shared-library` and the API tag |
| `web/src/lib/managers/shared-library-manager.svelte.ts` | New: Shared Library status and permission rules for the web |
| `web/src/routes/admin/system-settings/SharedLibrarySettings.svelte` | New: admin section to pick the two members or turn it off |
| `web/src/lib/services/asset.service.ts`, `web/src/lib/managers/asset-multi-select-manager.svelte.ts`, `web/src/lib/utils/asset-utils.ts` | Editing shared assets, move actions, trash rules |
| `web/src/lib/components/assets/thumbnail/Thumbnail.svelte`, `web/src/lib/components/asset-viewer/*` | Shared Library badge, "Shared by" info, edit and delete rules in the viewer |
| `web/src/routes/(user)/{photos,search,map,recently-added,albums}/…` | Selection actions for shared assets; library switcher on the photos page |
| `i18n/en.json` | New strings (other locales fall back to English) |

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
