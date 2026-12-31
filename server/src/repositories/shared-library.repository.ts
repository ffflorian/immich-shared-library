import { Injectable } from '@nestjs/common';
import { ExpressionBuilder, Kysely, Transaction, sql } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { AlbumUserRole, AssetVisibility } from 'src/enum.js';
import { DB } from 'src/schema/index.js';
import { anyUuid, asUuid } from 'src/utils/database.js';
import {
  SHARED_LIBRARY_ASSET_KEY,
  areSharedLibraryMembers,
  isVisibleInSharedLibrary,
} from 'src/utils/shared-library.js';

export type SharedLibraryAssetOwner = { id: string; ownerId: string };

const isOwnerNotAlbumMember = (eb: ExpressionBuilder<DB, 'album_asset'>) =>
  eb.not(
    eb.exists(
      eb
        .selectFrom('album_user as owner_membership')
        .innerJoin('asset as album_entry_asset', 'album_entry_asset.id', 'album_asset.assetId')
        .select(sql.lit(1).as('exists'))
        .whereRef('owner_membership.albumId', '=', 'album_asset.albumId')
        .whereRef('owner_membership.userId', '=', 'album_entry_asset.ownerId'),
    ),
  );

@Injectable()
export class SharedLibraryRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  @GenerateSql({ params: [DummyValue.UUID, [DummyValue.UUID]] })
  getRelatedAssetIds(ownerId: string, assetIds: string[]): Promise<string[]> {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }

    return this.db
      .selectFrom('asset')
      .select('asset.id')
      .where('asset.ownerId', '=', asUuid(ownerId))
      .where('asset.visibility', '!=', AssetVisibility.Locked)
      .where((eb) =>
        eb.or([
          eb('asset.id', '=', anyUuid(assetIds)),
          eb(
            'asset.id',
            'in',
            eb
              .selectFrom('asset as source')
              .select('source.livePhotoVideoId')
              .where('source.id', '=', anyUuid(assetIds))
              .where('source.livePhotoVideoId', 'is not', null)
              .$narrowType<{ livePhotoVideoId: string }>(),
          ),
          eb(
            'asset.stackId',
            'in',
            eb
              .selectFrom('asset as source')
              .select('source.stackId')
              .where('source.id', '=', anyUuid(assetIds))
              .where('source.stackId', 'is not', null)
              .$narrowType<{ stackId: string }>(),
          ),
        ]),
      )
      .execute()
      .then((assets) => assets.map(({ id }) => id));
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async share(assetIds: string[]): Promise<void> {
    if (assetIds.length === 0) {
      return;
    }

    await this.db.transaction().execute(async (tx) => {
      const shared = await tx
        .insertInto('asset_metadata')
        .values(assetIds.map((assetId) => ({ assetId, key: SHARED_LIBRARY_ASSET_KEY, value: {} })))
        .onConflict((oc) => oc.columns(['assetId', 'key']).doNothing())
        .returning('assetId')
        .execute();

      await this.resyncAssets(
        tx,
        shared.map(({ assetId }) => assetId),
      );
    });
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async unshare(assetIds: string[]): Promise<void> {
    if (assetIds.length === 0) {
      return;
    }

    await this.db.transaction().execute(async (tx) => {
      const unshared = await tx
        .deleteFrom('asset_metadata')
        .where('asset_metadata.assetId', '=', anyUuid(assetIds))
        .where('asset_metadata.key', '=', SHARED_LIBRARY_ASSET_KEY)
        .returning('assetId')
        .execute();

      const unsharedIds = unshared.map(({ assetId }) => assetId);
      await this.syncDeletesToOtherMember(tx, unsharedIds);
      await this.resyncAssets(tx, unsharedIds);
    });
  }

  @GenerateSql()
  async unshareAll(): Promise<number> {
    const result = await this.db
      .deleteFrom('asset_metadata')
      .where('asset_metadata.key', '=', SHARED_LIBRARY_ASSET_KEY)
      .executeTakeFirst();

    return Number(result.numDeletedRows);
  }

  @GenerateSql({ params: [[DummyValue.UUID], DummyValue.UUID] })
  async removeFromAlbumsOwnedBy(assetIds: string[], albumOwnerId: string): Promise<number> {
    if (assetIds.length === 0) {
      return 0;
    }

    const result = await this.db
      .deleteFrom('album_asset')
      .where('album_asset.assetId', '=', anyUuid(assetIds))
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('album_user')
            .select(sql.lit(1).as('exists'))
            .whereRef('album_user.albumId', '=', 'album_asset.albumId')
            .where('album_user.role', '=', AlbumUserRole.Owner)
            .where('album_user.userId', '=', asUuid(albumOwnerId)),
        ),
      )
      .where((eb) => isOwnerNotAlbumMember(eb))
      .executeTakeFirst();

    return Number(result.numDeletedRows);
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async removeFromOtherMembersAlbums(userIds: string[]): Promise<number> {
    if (userIds.length < 2) {
      return 0;
    }

    const result = await this.db
      .deleteFrom('album_asset')
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('album_user')
            .innerJoin('asset', 'asset.id', 'album_asset.assetId')
            .innerJoin('asset_metadata', (join) =>
              join
                .onRef('asset_metadata.assetId', '=', 'asset.id')
                .on('asset_metadata.key', '=', SHARED_LIBRARY_ASSET_KEY),
            )
            .select(sql.lit(1).as('exists'))
            .whereRef('album_user.albumId', '=', 'album_asset.albumId')
            .where('album_user.role', '=', AlbumUserRole.Owner)
            .where('album_user.userId', '=', anyUuid(userIds))
            .where('asset.ownerId', '=', anyUuid(userIds))
            .whereRef('asset.ownerId', '!=', 'album_user.userId'),
        ),
      )
      .where((eb) => isOwnerNotAlbumMember(eb))
      .executeTakeFirst();

    return Number(result.numDeletedRows);
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async countOtherMembersAlbumEntries(userIds: string[]): Promise<number> {
    if (userIds.length < 2) {
      return 0;
    }

    const { count } = await this.db
      .selectFrom('album_asset')
      .innerJoin('album_user', (join) =>
        join.onRef('album_user.albumId', '=', 'album_asset.albumId').on('album_user.role', '=', AlbumUserRole.Owner),
      )
      .innerJoin('asset', 'asset.id', 'album_asset.assetId')
      .innerJoin('asset_metadata', (join) =>
        join.onRef('asset_metadata.assetId', '=', 'asset.id').on('asset_metadata.key', '=', SHARED_LIBRARY_ASSET_KEY),
      )
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('album_user.userId', '=', anyUuid(userIds))
      .where('asset.ownerId', '=', anyUuid(userIds))
      .whereRef('asset.ownerId', '!=', 'album_user.userId')
      .where((eb) => isOwnerNotAlbumMember(eb))
      .executeTakeFirstOrThrow();

    return count;
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async countSharedAssets(ownerIds: string[]): Promise<number> {
    if (ownerIds.length === 0) {
      return 0;
    }

    const { count } = await this.db
      .selectFrom('asset_metadata')
      .innerJoin('asset', 'asset.id', 'asset_metadata.assetId')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('asset_metadata.key', '=', SHARED_LIBRARY_ASSET_KEY)
      .where('asset.ownerId', '=', anyUuid(ownerIds))
      .where('asset.deletedAt', 'is', null)
      .executeTakeFirstOrThrow();

    return count;
  }

  @GenerateSql({ params: [DummyValue.UUID, [DummyValue.UUID]] })
  async getVisibleAssetIds(viewerId: string, assetIds: string[]): Promise<Set<string>> {
    if (assetIds.length === 0) {
      return new Set();
    }

    const rows = await this.db
      .selectFrom('asset')
      .select('asset.id')
      .where('asset.id', '=', anyUuid(assetIds))
      .where((eb) => isVisibleInSharedLibrary(viewerId, eb))
      .execute();

    return new Set(rows.map(({ id }) => id));
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  getOwners(assetIds: string[]): Promise<SharedLibraryAssetOwner[]> {
    if (assetIds.length === 0) {
      return Promise.resolve([]);
    }

    return this.db
      .selectFrom('asset')
      .select(['asset.id', 'asset.ownerId'])
      .where('asset.id', '=', anyUuid(assetIds))
      .execute();
  }

  private async resyncAssets(tx: Transaction<DB>, assetIds: string[]) {
    if (assetIds.length === 0) {
      return;
    }

    const updatedAt = new Date();
    await tx.updateTable('asset').set({ updatedAt }).where('id', '=', anyUuid(assetIds)).execute();
    await tx.updateTable('asset_exif').set({ updatedAt }).where('assetId', '=', anyUuid(assetIds)).execute();
    await tx.updateTable('stack').set({ updatedAt }).where('primaryAssetId', '=', anyUuid(assetIds)).execute();
  }

  private async syncDeletesToOtherMember(tx: Transaction<DB>, assetIds: string[]) {
    if (assetIds.length === 0) {
      return;
    }

    await tx
      .insertInto('asset_audit')
      .columns(['assetId', 'ownerId'])
      .expression((eb) =>
        eb
          .selectFrom('asset')
          .innerJoin('user as member', (join) => join.onRef('member.id', '!=', 'asset.ownerId'))
          .select(['asset.id as assetId', 'member.id as ownerId'])
          .where('asset.id', '=', anyUuid(assetIds))
          .where((eb) => areSharedLibraryMembers(eb.ref('member.id'), eb.ref('asset.ownerId')))
          .where((eb) =>
            eb.not(
              eb.exists(
                eb
                  .selectFrom('partner')
                  .select(sql.lit(1).as('exists'))
                  .whereRef('partner.sharedById', '=', 'asset.ownerId')
                  .whereRef('partner.sharedWithId', '=', 'member.id'),
              ),
            ),
          )
          .where((eb) =>
            eb.or([
              eb('asset.visibility', '=', AssetVisibility.Locked),
              eb.not(
                eb.exists(
                  eb
                    .selectFrom('album_asset')
                    .innerJoin('album_user as owner_membership', 'owner_membership.albumId', 'album_asset.albumId')
                    .innerJoin('album_user as member_membership', 'member_membership.albumId', 'album_asset.albumId')
                    .select(sql.lit(1).as('exists'))
                    .whereRef('album_asset.assetId', '=', 'asset.id')
                    .whereRef('owner_membership.userId', '=', 'asset.ownerId')
                    .whereRef('member_membership.userId', '=', 'member.id'),
                ),
              ),
            ]),
          ),
      )
      .execute();
  }
}
