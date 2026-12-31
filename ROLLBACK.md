# Rollback

The fork makes no schema changes, so switching the server image is enough to go back. The database only has to be restored if data was damaged.

All commands run in the folder with `docker-compose.yml`.

## Before every update

Note the current image and back up the database:

```sh
docker compose config | grep immich-server:
docker compose exec -T database sh -c 'pg_dumpall -U "$POSTGRES_USER"' </dev/null | gzip > "immich-$(date +%F-%H%M).sql.gz"
```

## To an earlier fork image

This works between images with the same upstream version. For an older upstream version, first check whether migrations were added in between (`git diff vOLD vNEW -- server/src/schema/migrations`). If so, [restore the backup](#restoring-the-database) instead.

1. Set the earlier image and start it:
   ```sh
   TAG=v4.0.1-shared-library-<commit>
   sed -i "s|ghcr.io/ffflorian/immich-server:[^ \"]*|ghcr.io/ffflorian/immich-server:$TAG|" docker-compose*.yml
   docker compose config | grep immich-server:
   docker compose pull immich-server && docker compose up -d immich-server
   ```
2. [Reset the mobile app sync](#resetting-the-mobile-app-sync).

`7628353` is the last image without the sync to the official mobile app.

## To upstream Immich

1. Optional, for a clean state: turn off the Shared Library in **Administration → Settings → Shared Library**. This removes the other person's photos from albums.
2. In `docker-compose.yml`, set `immich-server` to `ghcr.io/immich-app/immich-server:vX.Y.Z` (the same version or later) and run `docker compose up -d immich-server`.
3. Optional: run **Administration → Job Queues → Extract metadata → All** to get upstream's place names back.
4. Optional cleanup:
   ```sql
   DELETE FROM asset_metadata  WHERE key = 'ffflorian.shared-library';
   DELETE FROM system_metadata WHERE key = 'ffflorian.shared-library';
   DELETE FROM asset_audit USING asset WHERE asset.id = asset_audit."assetId";
   ```
5. [Reset the mobile app sync](#resetting-the-mobile-app-sync).

Afterwards, every photo belongs only to its owner again. Likes, edits, faces and trash state stay as they are.

## Resetting the mobile app sync

Without a reset, the other person's photos stay in the official app. This makes every app load its data again on the next sync. Photos on the server and on the phones are not affected.

```sh
docker compose exec -T database sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "UPDATE session SET \"isPendingSyncReset\" = true;"' </dev/null
```

## Restoring the database

Only for damaged data or after a migration. Everything added to the database since the backup is lost, for example albums, likes and names. Follow [Immich's restore guide](https://docs.immich.app/administration/backup-and-restore) and start the image that was running when the backup was made.
