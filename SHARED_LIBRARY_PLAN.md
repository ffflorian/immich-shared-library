# Shared Library: plan for the private immich fork

Status: **planned, not started.** Implementation starts only after an explicit "go".

The goal is a shared library that works like Apple Photos, for two people, in a private fork of Immich.
Everything is designed so that switching back to upstream Immich is always possible.

## Ground rules

- **Never open a pull request against upstream (`immich-app/immich`).** All PRs, if any, target `ffflorian/immich-shared-library`. See [Never PR against upstream](#never-pr-against-upstream).
- **Switching back must always work:**
  - no database migrations
  - no schema changes
  - no changes to the system config JSON
  - the fork's own data lives under keys that upstream ignores
- **The fork is based on a release tag, not upstream `main`.** The base is **v4.0.1**.
- **Follow the repo's `AGENTS.md`:**
  - run all tasks through mise
  - never hand-edit generated files
  - put new strings in `i18n/en.json`, plus a German translation in `i18n/de.json` (Weblate never translates fork-only strings)
  - no code comments
- **Line references below are from upstream `main` (`4ffb74c5d`).** They may differ slightly in v3.4.2; the same code exists there.

## Decisions

| Topic | Decision |
|---|---|
| Name | **Shared Library** (key `ffflorian.shared-library`) |
| Participants | Exactly two users |
| Setup | Admin picks the two users in Administration → Settings → Shared Library |
| Which photos | Manual: the owner adds or removes their own photos |
| Clients | Server + web. The official mobile app is not changed, it shows shared photos through the partner sync |
| Rights of the other person | View, like, star rating, edit (date, location, description, crop/rotate), archive, faces, add to their own albums, move to trash, restore |
| Owner-only | Add to / remove from the Shared Library, delete permanently, stacks, `AssetCopy`, locked folder |
| Trash | The other person can only move to the trash. Nothing is deleted immediately. The owner gets a notification. Trashed shared photos appear in both trashes. Only the owner can delete permanently; otherwise the normal trash expiry applies |
| Removing a photo from the library | Also removes it from albums owned by the other person, except albums the photo's owner is a member of (e.g. a joint shared album), because the album itself still grants access |
| Turning the feature off | Nothing is copied. Each photo is visible only to its owner again. The other person's photos are removed from albums. Shared flags are kept, so turning it back on with the same pair restores the library (album entries are not restored). Choosing a different pair clears **all** shared flags, so a photo shared with one person never silently becomes shared with someone else |
| People / faces | Already shared through cluster groups, so person search and person pages include shared photos |
| Tags | Personal: tags you add to the other person's photo are visible only to you |
| Memories | Per person (other people's photos would show broken thumbnails after switching back) |
| Partner sharing | Should be off between the two of you, otherwise the partner sees all photos and manual sharing has no effect |
| Hosting | Own image `ghcr.io/ffflorian/immich-server`, public, `linux/amd64` only |

## Storage (no migrations)

| What | Where | After switching back to upstream |
|---|---|---|
| Members | `system_metadata`, key `ffflorian.shared-library`, `{ userIds: [a, b] }` | Ignored. Upstream only reads that table by specific keys (`server/src/repositories/system-metadata.repository.ts:19`) |
| Whether a photo is shared | `asset_metadata`, key `ffflorian.shared-library`, one row per shared photo | Ignored. Shows up as ordinary metadata in the API |
| Likes, rating, edits, archive, trash | The usual columns on the asset row | They stay. Favorites belong to the owner |
| Trash notifications | `notification`, type `Custom` | Rendered normally |

Upstream refuses to start if the database contains a migration it doesn't know (`server/src/repositories/database.repository.ts:388`), and it validates the system config JSON strictly (`server/src/utils/config.ts:135`). That is why none of these are used.

## Step 0: repository, CI and hosting

**Status:** done.
- Committed and pushed.
- `shared-library` is the default branch.
- All upstream workflows are disabled; only "Fork - Shared Library" is active.

Still open: after the first image push, make the `immich-server` package public.

### Repository

- The GitHub repo is renamed to `ffflorian/immich-shared-library`, and local `origin` points to it.
- `upstream` is `immich-app/immich`, fetch only. Its push URL is set to `DISABLED`.
- `gh repo set-default ffflorian/immich-shared-library` is set, so `gh pr create` targets the fork by default.

### Branches

- `main` stays as it was when forked.
- `shared-library` holds the feature, based on tag `v4.0.1`.
- For new upstream releases, merge the new tag into `shared-library` through a pull request.
- No release tags: every push to `shared-library` publishes an image tagged `v4.0.1-shared-library-<commit>`. The base version must be equal to or older than the version running in production; it must never be ahead of it.

### Never PR against upstream

- `gh` defaults to the fork (see above). Always pass `--repo ffflorian/immich-shared-library` explicitly anyway.
- `AGENTS.md` starts with a fork section that forbids PRs, issues and discussions on `immich-app/immich`. It replaces upstream's rules for contributors (no LLM-generated PRs, the feature freeze on sharing), which don't apply to the fork.
- Pushing to `upstream` fails locally.

### Disable upstream workflows

Nearly all upstream workflows use Immich's own GitHub app token (`create-workflow-token` with `PUSH_O_MATIC_*` secrets). That includes `test.yml` and `docker.yml`, so they fail on the fork.

- Disable them in GitHub (`gh workflow disable <name> -R ffflorian/immich-shared-library`) instead of deleting the files, so upstream merges don't conflict.

### Workflow `.github/workflows/fork-shared-library.yml`

The fork-specific file name means it never conflicts with upstream files. Every job only runs in `ffflorian/immich-shared-library`.

- **Triggers:** push to `shared-library`, pull requests into `shared-library`, and manual runs (`workflow_dispatch`).
- **Test jobs:**
  - **`server-unit`:** `mise run //server:ci-unit` (format, lint, type check, unit tests)
  - **`server-medium`:** `mise run ci-medium`, with a GHCR login for the test images. The tests run on Postgres 19 like the live server, while upstream uses Postgres 14 (`server/test/medium/globalSetup.ts`)
  - **`web`:** `mise run ci-unit` (format, type check, svelte-check, unit tests) and `mise run lint`
  - **`i18n`:** prettier on `i18n/`; fails if anything changes
  - **`open-api`:** regenerates the spec and the TypeScript SDK; fails if either changes
- **`image` job** (every push to `shared-library` and manual runs; needs all test jobs):
  - buildx, then GHCR login with `GITHUB_TOKEN` (`packages: write`)
  - `docker/build-push-action` with `file: server/Dockerfile`, `context: .`, `platforms: linux/amd64`, and a `type=gha` cache
  - tag: `ghcr.io/ffflorian/immich-server:v<server/package.json version>-shared-library-<commit>`
  - passes `BUILD_REPOSITORY=ffflorian/immich-shared-library`, so the version info and source link in the web UI point to the fork
- Actions are pinned to the same commit SHAs as upstream.

### Dockerfile

- `server/Dockerfile` has a new `BUILD_REPOSITORY` build argument (default `immich-app/immich`) instead of hard-coded upstream URLs.

### Hosting (`docker-compose.yml`)

Only the server image changes. Postgres, Redis and machine learning stay on upstream v4.0.1.

```yaml
immich-server:
  image: ghcr.io/ffflorian/immich-server:v4.0.1-shared-library-<commit>
```

**License (AGPL-3.0):** the fork repo is public, which satisfies the source requirement.

## Step 1: server

**Status:** done. Unit tests, medium tests against Postgres, lint, type check, OpenAPI and SQL files are up to date.

### New files (keeps rebasing easy)

- **`server/src/repositories/shared-library.repository.ts`**
  - members: read and write in `system_metadata`
  - shared flags: read and write in `asset_metadata`
  - removing photos from the other member's albums
- **`server/src/services/shared-library.service.ts`**
  - **membership:** get and set (admin only). When saving a different pair:
    - delete all shared flags (also on the first activation, which removes stale flags)
    - remove the other person's photos from albums
  - **turning it off:** keep the flags and remove the other person's photos from albums
  - **a deleted user** switches the library off
  - **`share(assetIds)`**, owner only:
    - live-photo video parts and all photos in a stack go along with the main photo
    - photos in the locked folder are refused
  - **`unshare(assetIds)`**, owner only:
    - deletes the flag
    - removes the photo from albums owned by the other member (`album_asset` doesn't record who added a photo, so album ownership is the rule), but keeps it in albums the photo's owner is a member of (same rule when turning the feature off)
  - **when the owner moves a photo to the locked folder,** it is unshared automatically
- **`server/src/utils/shared-library.ts`:** a single scope condition used by every query:

  ```
  asset.ownerId = me
    OR (asset.ownerId = other AND <shared> AND visibility != locked)
  ```

  Parameter `library`: `both` (default) | `personal` | `shared`.
- **Controller + DTOs:**
  - `GET /shared-library` (members, for the web)
  - `PUT /shared-library/assets` and `DELETE /shared-library/assets`
  - `GET /admin/shared-library` and `PUT /admin/shared-library` (admin only)

### Changes to existing files

1. **Access** (`server/src/utils/access.ts`, `server/src/repositories/access.repository.ts`)
   - New check `sharedLibrary.checkAccess(userId, assetIds)`, which allows:
     - `AssetRead`, `AssetView`, `AssetDownload`
     - `AssetShare` (albums, `server/src/services/album.service.ts:242`)
     - `AssetUpdate`, except setting `visibility = locked`
     - `AssetEditGet`, `AssetEditCreate`, `AssetEditDelete`
     - `PersonCreate`, `PersonReassign`, `FaceDelete`
   - New permission for moving to the trash and restoring. Restore currently uses `AssetDelete` (`server/src/services/trash.service.ts:20`), so the two have to be separated.
   - Owner only: permanent delete, `AssetCopy`, stacks (`server/src/services/stack.service.ts:23`), share/unshare.
2. **Delete/trash** (`server/src/services/asset.service.ts` `deleteAll`, `server/src/services/trash.service.ts`, `server/src/repositories/trash.repository.ts`)
   - `force` on someone else's photo → 403.
   - Trashing someone else's photo sends the owner one `Custom` notification per action ("<name> moved N of your photos to the trash", `data: { link: '/trash' }`).
   - "Restore all" includes trashed shared photos.
   - `empty` stays limited to your own photos.
3. **Live updates:** websocket events (`on_asset_trash`, `on_asset_restore`, `on_asset_update`, resource changes) go to both members (`server/src/services/notification.service.ts:211`).
4. **Queries use the scope condition** (about 20 places by owner today):
   - **timeline:** `server/src/services/timeline.service.ts` and the bucket queries in `server/src/repositories/asset.repository.ts`, including favorites, archive, trash and person pages. Allow shared photos in the "other users" check at `server/src/services/timeline.service.ts:63`.
   - **search:** `server/src/services/search.service.ts` `getUserIdsToSearch`, plus the scope for the new search API (`resolveSearchScopeV3`): metadata, smart, OCR, statistics, random, large, suggestions, cities
   - **map:** `server/src/services/map.service.ts`, `server/src/repositories/map.repository.ts`
   - **explore:** `getAssetIdByCity`, `getRecentlyCreatedAssetIds`
   - **sidebar counts:** `getStatistics`
5. **Responses**
   - Favorites are visible on shared photos. Today they are hidden for non-owners in two places: `server/src/dtos/asset-response.dto.ts:221` and `server/src/repositories/asset.repository.ts:840`.
   - New field `isShared` on `AssetResponseDto` and as a column in the timeline bucket response.
6. **Reserved key:** the generic metadata endpoints (`PUT/DELETE /assets/metadata`, `/assets/:id/metadata`) refuse writes to `ffflorian.shared-library`.
7. **Regenerate the clients:** `mise //:open-api`.

## Step 2: web

**Status:** done. Type check, Svelte check, lint and all web unit tests pass, including new tests for the permission rules, the library switcher and the admin section.

1. **Admin page:** "Shared Library" section under `web/src/routes/admin/system-settings/`.
   - It has its own endpoint and is not part of the system config.
   - Picking or removing users asks for confirmation and says how many photos and album entries are affected.
2. **Permission helper** (`canEditAsset`, `canDeletePermanently`, `canShareToLibrary`), wired into the roughly 70 ownership checks, including:
   - `web/src/lib/managers/asset-multi-select-manager.svelte.ts`
   - `web/src/lib/components/asset-viewer/AssetViewerNavBar.svelte`
   - the `DetailPanel*.svelte` files
   - `web/src/lib/services/asset.service.ts`
   - the timeline routes
3. **Share actions**
   - "Move to Shared Library" / "Move to Personal Library" in the selection bar and the viewer menu, only for your own photos.
   - Moving back asks for confirmation and mentions that the photo is removed from the other person's albums.
4. **Badge:** a Shared Library icon on thumbnails (`web/src/lib/components/assets/thumbnail/Thumbnail.svelte`) and in the viewer. The info panel shows "Shared by <name>" or "In Shared Library".
5. **Deleting**
   - On the other person's photos: no "delete permanently", and shift+delete only moves to the trash.
   - The confirmation says the owner will be notified.
6. **Trash**
   - Permanent delete is disabled for photos that aren't yours.
   - "Empty trash" says how many photos stay because they belong to the other person.
7. **Library switcher:** "Both / Personal / Shared" in the timeline.
8. **Notification:** clicking the `Custom` notification opens `data.link`.
9. **Text:** add strings to `i18n/en.json` and `i18n/de.json`, then run `mise //:i18n:format-fix`.

## Step 3: tests and docs

**Status:** done.

- **Unit specs:** access rules, `deleteAll` (force on someone else's photo), restore, share/unshare (live photo, stack, locked), album cleanup, notification, membership changes, the reserved metadata key.
- **Medium tests** (`server/test/medium`) for the scope condition: timeline, search, map, trash.
- **End-to-end flow, as a medium test** (`server/test/medium/specs/services/shared-library.service.spec.ts`) against a real Postgres instead of a separate `e2e/` test. The fork's CI doesn't run upstream's e2e suite. It covers:
  1. The admin sets up the library.
  2. A shares a photo; B sees it (A's other photos stay hidden), likes it, finds it in search and can add it to an album.
  3. B's permanent delete is refused; B trashes it, A gets a notification and sees it in the trash; B's "empty trash" leaves it; B restores it.
  4. A unshares it, and it disappears from B's album.
  5. The admin turns the library off and on again; choosing a different pair clears the shared photos.
- **Manual check after deploying:** the steps above in the browser, with two accounts.
- **`FORK.md`** with the feature list, the branch and release process, and the rollback steps.

## Switching back to upstream

1. Optional, for a clean state: turn off Shared Library in the admin settings. This removes the other person's photos from albums.
2. In `docker-compose.yml`, set `immich-server` back to `ghcr.io/immich-app/immich-server:v4.0.1` or any later version.
3. Optional cleanup:
   ```sql
   DELETE FROM asset_metadata  WHERE key = 'ffflorian.shared-library';
   DELETE FROM system_metadata WHERE key = 'ffflorian.shared-library';
   DELETE FROM asset_audit USING asset WHERE asset.id = asset_audit."assetId";
   ```

Afterwards, every photo belongs only to its owner again. Likes, edits, faces and trash state stay as they are. Without step 1, albums keep the other person's photos.

## Official mobile app

The app reads its timeline from a local database that is filled by `/sync/stream`. The server uses the app's partner support, so the app itself is unchanged:

- The other member is sent as a partner with `inTimeline: true`, without a row in `partner`. A regular partner takes precedence and syncs their whole library.
- The partner asset, EXIF and stack streams also contain the photos the other member shared.
- Sharing touches the asset, its EXIF data and its stack, so that they get a new `updateId` and older photos are synced too.
- Unsharing adds an `asset_audit` row with the **other member** as owner, which deletes the photo from their app only.
- Photos in a joint album that aren't shared are sent with the visibility `archive`. The app shows them in the album, but not in the timeline.
- Changing the members, turning the feature off or removing a regular partner resets the sync of the affected sessions.

## Known limitations

- **Official mobile app:** shows the other person's shared photos as photos of a partner, see [Official mobile app](#official-mobile-app). They are view-only there and have no badge or like. The delete rules still apply, because the server enforces them.
- **Official mobile app and joint albums:** photos that are only visible through a joint album appear as archived in the app. After they are removed from the album, the app keeps their entry until its sync is reset. It is only shown on the map with archived photos turned on.
- **Imora (third-party iOS app):** only lets a user select and edit their own photos. For requests whose `User-Agent` starts with `Imora`, the server reports Shared Library photos as owned by the viewer (`reportSharedAssetsAsOwned` on `AuthDto`). Stored data, access checks, live updates and all other clients keep the real owner. Imora therefore also offers permanent delete and the locked folder for the other person's photos, and the server refuses both.
- **Tags and memories** stay per person.
- **Upstream updates:** each one needs a merge of the new tag plus a check of the ownership checks. New ones upstream may need the scope condition too.

## Feedback round 1 (2026-12-13)

Done:

1. **Library switcher:** a small pill with three icon buttons (Both, Personal, Shared) floating top-right next to the scrubber, replacing the text buttons that sat on top of the grid. When Personal or Shared is active, the pill shows its name. It is hidden while selecting.
2. **Mixed selections:** "Move to Shared Library" and "Move to Personal Library" show up as soon as the selection holds at least one of the user's own items that can be moved, and move only those. The toast says how many items of the other member were skipped. Requests are sent in chunks of 1,000 IDs.
3. **Joint albums:** moving a photo back to the Personal Library (or turning the feature off) no longer removes it from albums the photo's owner is a member of.
4. **German translations:** all fork strings are translated in `i18n/de.json`.
5. **CI images:** every push to `shared-library` publishes `v<version>-shared-library-<commit>` once the tests pass (previously only manual runs, as `shared-library-sha-<commit>`).
