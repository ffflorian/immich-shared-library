# Switching back to upstream Immich

The fork makes no schema changes, so switching the server image is enough. The database doesn't have to be restored.

1. Optional, for a clean state: turn off the Shared Library in **Administration → Settings → Shared Library**. This removes the other person's photos from albums.
2. In the folder with `docker-compose.yml`, switch to the official image (the same version as the fork or later):
   ```sh
   TAG=v4.0.1
   sed -i "s|ghcr.io/ffflorian/immich-server:[^ \"]*|ghcr.io/immich-app/immich-server:$TAG|" docker-compose*.yml
   docker compose config | grep immich-server:
   docker compose pull immich-server && docker compose up -d immich-server
   ```
3. Optional: remove the fork's data:
   ```sh
   docker compose exec -T database sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'EOS'
   DELETE FROM asset_metadata  WHERE key = 'ffflorian.shared-library';
   DELETE FROM system_metadata WHERE key = 'ffflorian.shared-library';
   DELETE FROM asset_audit USING asset WHERE asset.id = asset_audit."assetId";
   EOS
   ```
4. Reset the sync of the official mobile app. Otherwise the other person's photos stay in it. Photos on the server and on the phones are not affected.
   ```sh
   docker compose exec -T database sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "UPDATE session SET \"isPendingSyncReset\" = true;"' </dev/null
   ```
5. Optional: run **Administration → Job Queues → Extract metadata → All** to get upstream's place names back.

Afterwards, every photo belongs only to its owner again. Likes, edits, faces and trash state stay as they are.
