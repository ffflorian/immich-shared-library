# immich-shared-library

A privately hosted fork of [Immich](https://github.com/immich-app/immich) with an Apple-Photos-style **Shared Library** for two people. The feature plan is in [`SHARED_LIBRARY_PLAN.md`](SHARED_LIBRARY_PLAN.md).

The fork never sends pull requests, issues or discussions to `immich-app/immich`.

## Branches and remotes

| Name | Purpose |
|---|---|
| `origin` | `ffflorian/immich-shared-library` (this fork) |
| `upstream` | `immich-app/immich`, fetch only (push is disabled locally) |
| `shared-library` | The feature branch, based on an upstream **release tag** (currently `v3.4.2`) |
| `main` | Left as it was when forked; not used for releases |

Never base the fork on upstream `main`. A build from `main` migrates the database to an unreleased version, and switching back to a stable upstream release would no longer be possible.

## Updating to a new upstream release

1. `git fetch upstream tag vX.Y.Z --no-tags`
2. Rebase `shared-library` onto `vX.Y.Z`.
3. Check the ownership checks in `server/src/utils/access.ts` and the owner-scoped queries for new places that need the Shared Library scope.
4. Run the CI (push the branch), then tag a release.

The image's base version must be equal to or older than the version running in production, never newer.

## Releasing an image

1. Tag the commit on `shared-library` as `vX.Y.Z-shared-library.N`, where `vX.Y.Z` is the upstream base version from `server/package.json`, and push the tag.
2. The workflow `.github/workflows/fork-shared-library.yml` runs the tests, then builds `server/Dockerfile` for `linux/amd64` and pushes:
   - `ghcr.io/ffflorian/immich-server:vX.Y.Z-shared-library.N`
   - `ghcr.io/ffflorian/immich-server:shared-library-latest`
3. A manual run (`workflow_dispatch`) pushes `shared-library-sha-<commit>` for testing.

## Hosting

Only the server image differs from upstream. Postgres, Redis and machine learning stay on upstream images of the same version.

```yaml
immich-server:
  image: ghcr.io/ffflorian/immich-server:v3.4.2-shared-library.1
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

Upstream's own workflows are disabled in the GitHub Actions settings rather than deleted, so rebases don't conflict.
