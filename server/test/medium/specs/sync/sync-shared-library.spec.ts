import { Kysely } from 'kysely';
import { AlbumUserRole, AssetVisibility, SyncEntityType, SyncRequestType, SystemMetadataKey } from 'src/enum.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { PartnerRepository } from 'src/repositories/partner.repository.js';
import { ResourceRepository } from 'src/repositories/resource.repository.js';
import { SessionRepository } from 'src/repositories/session.repository.js';
import { SharedLibraryRepository } from 'src/repositories/shared-library.repository.js';
import { SystemMetadataRepository } from 'src/repositories/system-metadata.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { DB } from 'src/schema/index.js';
import { PartnerService } from 'src/services/partner.service.js';
import { SharedLibraryService } from 'src/services/shared-library.service.js';
import { SyncTestContext, newMediumService } from 'test/medium.factory.js';
import { getKyselyDB } from 'test/utils.js';

const PARTNER_TYPES = [
  SyncRequestType.PartnersV1,
  SyncRequestType.AssetsV2,
  SyncRequestType.StacksV1,
  SyncRequestType.PartnerAssetsV2,
  SyncRequestType.PartnerStacksV1,
  SyncRequestType.AlbumAssetsV2,
  SyncRequestType.PartnerAssetExifsV1,
];

const setup = async () => {
  const database: Kysely<DB> = await getKyselyDB();
  const ctx = new SyncTestContext(database);
  const { auth, user: viewer } = await ctx.newSyncAuthUser();
  const { auth: ownerAuth, user: owner } = await ctx.newSyncAuthUser();
  await ctx.get(SystemMetadataRepository).set(SystemMetadataKey.SharedLibrary, { userIds: [viewer.id, owner.id] });

  const newPhoto = async (ownerId = owner.id) => {
    const { asset } = await ctx.newAsset({ ownerId });
    await ctx.newExif({ assetId: asset.id, make: 'Canon' });
    return asset;
  };

  const sync = async (as = auth) => {
    const response = await ctx.syncStream(as, PARTNER_TYPES);
    await ctx.syncAckAll(as, response);
    return response
      .filter(({ type }) => type !== SyncEntityType.SyncCompleteV1 && type !== SyncEntityType.SyncAckV1)
      .map(({ type, data }) => ({ type, data: data as Record<string, unknown> }));
  };

  const sharedLibrary = ctx.get(SharedLibraryRepository);
  return { database, ctx, auth, ownerAuth, viewer, owner, newPhoto, sync, sharedLibrary };
};

const upserted = (asset: { id: string }) => [
  { type: SyncEntityType.PartnerAssetV2, data: expect.objectContaining({ id: asset.id }) },
  { type: SyncEntityType.PartnerAssetExifV1, data: expect.objectContaining({ assetId: asset.id }) },
];

describe('Shared Library sync', () => {
  it('should sync the other member as a partner with their shared photos only', async () => {
    const { viewer, owner, newPhoto, sync, sharedLibrary } = await setup();
    const shared = await newPhoto();
    await newPhoto();
    await sharedLibrary.share([shared.id]);

    await expect(sync()).resolves.toEqual([
      { type: SyncEntityType.PartnerV1, data: { sharedById: owner.id, sharedWithId: viewer.id, inTimeline: true } },
      ...upserted(shared),
    ]);
    await expect(sync()).resolves.toEqual([]);
  });

  it('should not sync shared photos to users outside the Shared Library', async () => {
    const { ctx, newPhoto, sync, sharedLibrary } = await setup();
    const { auth: strangerAuth } = await ctx.newSyncAuthUser();
    const shared = await newPhoto();
    await sharedLibrary.share([shared.id]);

    await expect(sync(strangerAuth)).resolves.toEqual([]);
  });

  it('should not sync locked photos', async () => {
    const { ctx, newPhoto, sync, sharedLibrary } = await setup();
    const shared = await newPhoto();
    await sharedLibrary.share([shared.id]);
    await ctx.get(AssetRepository).update({ id: shared.id, visibility: AssetVisibility.Locked });

    await expect(sync()).resolves.toEqual([expect.objectContaining({ type: SyncEntityType.PartnerV1 })]);
  });

  it('should sync an old photo that is shared later', async () => {
    const { newPhoto, sync, sharedLibrary } = await setup();
    const first = await newPhoto();
    const second = await newPhoto();
    await sharedLibrary.share([second.id]);
    await sync();

    await sharedLibrary.share([first.id]);
    await expect(sync()).resolves.toEqual(upserted(first));
  });

  it('should sync changes to a shared photo', async () => {
    const { ctx, newPhoto, sync, sharedLibrary } = await setup();
    const shared = await newPhoto();
    await sharedLibrary.share([shared.id]);
    await sync();

    await ctx.softDeleteAsset(shared.id);
    await expect(sync()).resolves.toEqual([
      {
        type: SyncEntityType.PartnerAssetV2,
        data: expect.objectContaining({ id: shared.id, deletedAt: expect.any(String) }),
      },
    ]);
  });

  it('should delete an unshared photo for the other member only and restore it when shared again', async () => {
    const { ctx, ownerAuth, newPhoto, sync, sharedLibrary } = await setup();
    const shared = await newPhoto();
    await sharedLibrary.share([shared.id]);
    await sync();
    await sync(ownerAuth);

    await sharedLibrary.unshare([shared.id]);
    await expect(sync()).resolves.toEqual([{ type: SyncEntityType.AssetDeleteV1, data: { assetId: shared.id } }]);
    await expect(sync(ownerAuth)).resolves.toEqual([
      { type: SyncEntityType.AssetV2, data: expect.objectContaining({ id: shared.id }) },
    ]);

    await sharedLibrary.share([shared.id]);
    await expect(sync()).resolves.toEqual(upserted(shared));

    await ctx.get(AssetRepository).remove({ id: shared.id });
    await expect(sync()).resolves.toEqual([
      { type: SyncEntityType.PartnerAssetDeleteV1, data: { assetId: shared.id } },
    ]);
  });

  it("should not delete the owner's photo when both members are also regular partners", async () => {
    const { ctx, ownerAuth, viewer, owner, newPhoto, sync, sharedLibrary } = await setup();
    await ctx.newPartner({ sharedById: viewer.id, sharedWithId: owner.id });
    const shared = await newPhoto();
    await sharedLibrary.share([shared.id]);
    await sync(ownerAuth);

    await sharedLibrary.unshare([shared.id]);
    await expect(sync(ownerAuth)).resolves.toEqual([
      { type: SyncEntityType.AssetV2, data: expect.objectContaining({ id: shared.id }) },
    ]);
  });

  it('should hide an unshared photo in a joint album from the timeline until it is shared again', async () => {
    const { ctx, viewer, owner, newPhoto, sync, sharedLibrary } = await setup();
    const shared = await newPhoto();
    await sharedLibrary.share([shared.id]);
    const { album } = await ctx.newAlbum({ ownerId: owner.id }, [shared.id]);
    await ctx.newAlbumUser({ albumId: album.id, userId: viewer.id, role: AlbumUserRole.Editor });
    await expect(sync()).resolves.toContainEqual({
      type: SyncEntityType.AlbumAssetCreateV2,
      data: expect.objectContaining({ id: shared.id, visibility: AssetVisibility.Timeline }),
    });

    await sharedLibrary.unshare([shared.id]);
    await expect(sync()).resolves.toEqual([
      {
        type: SyncEntityType.AlbumAssetUpdateV2,
        data: expect.objectContaining({ id: shared.id, visibility: AssetVisibility.Archive }),
      },
    ]);

    await sharedLibrary.share([shared.id]);
    const reshared = await sync();
    expect(reshared.map(({ data }) => data.visibility).filter(Boolean)).toEqual([
      AssetVisibility.Timeline,
      AssetVisibility.Timeline,
    ]);
  });

  it('should hide joint album photos that were never shared from the timeline', async () => {
    const { ctx, viewer, owner, newPhoto, sync } = await setup();
    const photo = await newPhoto();
    const { album } = await ctx.newAlbum({ ownerId: owner.id }, [photo.id]);
    await ctx.newAlbumUser({ albumId: album.id, userId: viewer.id, role: AlbumUserRole.Editor });

    await expect(sync()).resolves.toContainEqual({
      type: SyncEntityType.AlbumAssetCreateV2,
      data: expect.objectContaining({ id: photo.id, visibility: AssetVisibility.Archive }),
    });
  });

  it('should sync stacks of shared photos', async () => {
    const { ctx, owner, newPhoto, sync, sharedLibrary } = await setup();
    const assets = [await newPhoto(), await newPhoto()];
    const { result: stack } = await ctx.newStack(
      { ownerId: owner.id },
      assets.map(({ id }) => id),
    );
    await sync();

    await sharedLibrary.share(assets.map(({ id }) => id));
    await expect(sync()).resolves.toEqual(
      expect.arrayContaining([
        { type: SyncEntityType.PartnerStackV1, data: expect.objectContaining({ id: stack.id }) },
      ]),
    );
  });

  it('should prefer a regular partner and sync all of their photos', async () => {
    const { ctx, viewer, owner, newPhoto, sync } = await setup();
    await ctx.newPartner({ sharedById: owner.id, sharedWithId: viewer.id, inTimeline: false });
    const photo = await newPhoto();

    await expect(sync()).resolves.toEqual([
      { type: SyncEntityType.PartnerV1, data: { sharedById: owner.id, sharedWithId: viewer.id, inTimeline: false } },
      ...upserted(photo),
    ]);
  });

  it('should reset the sync of both members when the Shared Library is turned off', async () => {
    const { database, ctx, auth, ownerAuth, sync } = await setup();
    await sync();
    const { sut } = newMediumService(SharedLibraryService, {
      database,
      real: [SessionRepository, SharedLibraryRepository, SystemMetadataRepository, UserRepository],
      mock: [LoggingRepository],
    });

    await sut.updateAdmin({ userIds: [] });

    for (const member of [auth, ownerAuth]) {
      await expect(ctx.syncStream(member, PARTNER_TYPES)).resolves.toEqual([
        { type: SyncEntityType.SyncResetV1, data: {}, ack: 'SyncResetV1|reset' },
      ]);
    }
  });

  it('should reset the sync when a regular partner is removed', async () => {
    const { database, ctx, auth, ownerAuth, viewer, owner, sync } = await setup();
    await ctx.newPartner({ sharedById: owner.id, sharedWithId: viewer.id });
    await sync();
    const { sut } = newMediumService(PartnerService, {
      database,
      real: [PartnerRepository, SessionRepository, SystemMetadataRepository],
      mock: [LoggingRepository, ResourceRepository],
    });

    await sut.remove(ownerAuth, viewer.id);

    await expect(ctx.syncStream(auth, PARTNER_TYPES)).resolves.toEqual([
      { type: SyncEntityType.SyncResetV1, data: {}, ack: 'SyncResetV1|reset' },
    ]);
  });
});
