import { BadRequestException } from '@nestjs/common';
import { Kysely } from 'kysely';
import {
  AlbumUserRole,
  AssetStatus,
  AssetVisibility,
  NotificationType,
  Permission,
  SystemMetadataKey,
} from 'src/enum.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { DatabaseRepository } from 'src/repositories/database.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { JobRepository } from 'src/repositories/job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { NotificationRepository } from 'src/repositories/notification.repository.js';
import { PartnerRepository } from 'src/repositories/partner.repository.js';
import { PersonRepository } from 'src/repositories/person.repository.js';
import { ResourceRepository } from 'src/repositories/resource.repository.js';
import { SearchRepository } from 'src/repositories/search.repository.js';
import { SessionRepository } from 'src/repositories/session.repository.js';
import { SharedLibraryRepository } from 'src/repositories/shared-library.repository.js';
import { SystemMetadataRepository } from 'src/repositories/system-metadata.repository.js';
import { TrashRepository } from 'src/repositories/trash.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { WebsocketRepository } from 'src/repositories/websocket.repository.js';
import { DB } from 'src/schema/index.js';
import { AssetService } from 'src/services/asset.service.js';
import { SearchService } from 'src/services/search.service.js';
import { SharedLibraryService } from 'src/services/shared-library.service.js';
import { TimelineService } from 'src/services/timeline.service.js';
import { TrashService } from 'src/services/trash.service.js';
import { requireAccess } from 'src/utils/access.js';
import { SharedLibraryFilter } from 'src/utils/shared-library.js';
import { MediumTestContext, newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

const real = [
  AccessRepository,
  AlbumRepository,
  AssetRepository,
  DatabaseRepository,
  NotificationRepository,
  PartnerRepository,
  PersonRepository,
  SearchRepository,
  SessionRepository,
  SharedLibraryRepository,
  SystemMetadataRepository,
  TrashRepository,
  UserRepository,
];
const mock = [LoggingRepository, WebsocketRepository, EventRepository, JobRepository, ResourceRepository];

const setup = async () => {
  const database: Kysely<DB> = await getKyselyDB();
  const create = <S extends Parameters<typeof newMediumService>[0]>(Service: S) => {
    const service = newMediumService(Service, { database, real, mock });
    service.ctx.getMock(WebsocketRepository).clientSend.mockReturnValue(void 0);
    service.ctx.getMock(EventRepository).emit.mockResolvedValue(void 0);
    service.ctx.getMock(JobRepository).queue.mockResolvedValue(void 0);
    service.ctx.getMock(JobRepository).queueAll.mockResolvedValue(void 0);
    return service;
  };
  const assetService = create(AssetService);
  const services = {
    sharedLibrary: create(SharedLibraryService),
    timeline: create(TimelineService).sut,
    asset: assetService.sut,
    search: create(SearchService).sut,
    trash: create(TrashService).sut,
  };
  const ctx: MediumTestContext = services.sharedLibrary.ctx;

  const { user: owner } = await ctx.newUser();
  const { user: partner } = await ctx.newUser();
  const { user: stranger } = await ctx.newUser();

  const newPhoto = async (ownerId: string, overrides: { visibility?: AssetVisibility; isFavorite?: boolean } = {}) => {
    const { asset } = await ctx.newAsset({ ownerId, localDateTime: new Date('2024-01-15'), ...overrides });
    await ctx.newExif({ assetId: asset.id, make: 'Canon', city: 'Berlin' });
    return asset;
  };

  return {
    ctx,
    assetCtx: assetService.ctx,
    sut: services.sharedLibrary.sut,
    timeline: services.timeline,
    asset: services.asset,
    search: services.search,
    trash: services.trash,
    access: ctx.get(AccessRepository),
    owner,
    partner,
    stranger,
    ownerAuth: factory.auth({ user: owner }),
    partnerAuth: factory.auth({ user: partner }),
    strangerAuth: factory.auth({ user: stranger }),
    newPhoto,
  };
};

const timelineAssetIds = async (timeline: TimelineService, auth: ReturnType<typeof factory.auth>, dto = {}) => {
  const json = await timeline.getTimeBucket(auth, { timeBucket: '2024-01-01', ...dto });
  return JSON.parse(json) as {
    id: string[];
    ownerId: string[];
    isFavorite: boolean[];
    isShared: boolean[];
  };
};

const setupImora = async () => {
  const context = await setup();
  const { sut, ownerAuth, partnerAuth, owner, partner, newPhoto } = context;
  const shared = await newPhoto(owner.id);
  await sut.updateAdmin({ userIds: [owner.id, partner.id] });
  await sut.shareAssets(ownerAuth, { ids: [shared.id] });
  return { ...context, shared, imoraAuth: { ...partnerAuth, reportSharedAssetsAsOwned: true } };
};

describe(SharedLibraryService.name, () => {
  it('should only show shared photos of the other member', async () => {
    const { sut, timeline, ownerAuth, partnerAuth, strangerAuth, owner, partner, newPhoto } = await setup();
    const shared = await newPhoto(owner.id);
    const personal = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });

    await sut.shareAssets(ownerAuth, { ids: [shared.id] });

    await expect(timelineAssetIds(timeline, partnerAuth)).resolves.toMatchObject({ id: [shared.id], isShared: [true] });
    await expect(timelineAssetIds(timeline, strangerAuth)).resolves.toMatchObject({ id: [] });

    const ownerBucket = await timelineAssetIds(timeline, ownerAuth);
    expect(new Set(ownerBucket.id)).toEqual(new Set([shared.id, personal.id]));
    expect(ownerBucket.isShared[ownerBucket.id.indexOf(shared.id)]).toBe(true);
    expect(ownerBucket.isShared[ownerBucket.id.indexOf(personal.id)]).toBe(false);
  });

  describe('clients that only allow selecting own assets', () => {
    it('should report shared photos as owned by the viewer', async () => {
      const { timeline, asset, search, imoraAuth, partner, shared } = await setupImora();

      await expect(timelineAssetIds(timeline, imoraAuth)).resolves.toMatchObject({
        id: [shared.id],
        ownerId: [partner.id],
      });
      await expect(asset.get(imoraAuth, shared.id)).resolves.toMatchObject({ ownerId: partner.id, isShared: true });
      const { assets } = await search.searchMetadata(imoraAuth, { size: 10 });
      expect(assets.items).toEqual([expect.objectContaining({ id: shared.id, ownerId: partner.id })]);
    });

    it('should report the real owner to all other clients', async () => {
      const { timeline, asset, partnerAuth, owner, shared } = await setupImora();

      await expect(timelineAssetIds(timeline, partnerAuth)).resolves.toMatchObject({ ownerId: [owner.id] });
      await expect(asset.get(partnerAuth, shared.id)).resolves.toMatchObject({ ownerId: owner.id });
    });

    it('should report the real owner of photos that are not in the Shared Library', async () => {
      const { ctx, timeline, imoraAuth, owner, partner, newPhoto } = await setupImora();
      const personal = await newPhoto(owner.id);
      const { album } = await ctx.newAlbum({ ownerId: owner.id }, [personal.id]);
      await ctx.newAlbumUser({ albumId: album.id!, userId: partner.id, role: AlbumUserRole.Viewer });

      await expect(timelineAssetIds(timeline, imoraAuth, { albumId: album.id })).resolves.toMatchObject({
        id: [personal.id],
        ownerId: [owner.id],
      });
    });

    it('should broadcast the real owner in live updates', async () => {
      const { assetCtx, asset, imoraAuth, owner, shared } = await setupImora();

      await expect(asset.update(imoraAuth, shared.id, { isFavorite: true })).resolves.toMatchObject({
        ownerId: imoraAuth.user.id,
        isFavorite: true,
      });

      const { calls } = assetCtx.getMock(WebsocketRepository).clientSend.mock;
      const updates = calls.filter(([event]) => event === 'on_asset_update');
      const payload = expect.objectContaining({ id: shared.id, ownerId: owner.id });
      expect(updates).toEqual([
        ['on_asset_update', imoraAuth.user.id, payload],
        ['on_asset_update', owner.id, payload],
      ]);
    });

    it('should still only let the owner lock or permanently delete', async () => {
      const { asset, imoraAuth, shared } = await setupImora();

      await expect(asset.deleteAll(imoraAuth, { ids: [shared.id], force: true })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(
        asset.updateAll(imoraAuth, { ids: [shared.id], visibility: AssetVisibility.Locked }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  it('should filter by library', async () => {
    const { sut, timeline, ownerAuth, partnerAuth, owner, partner, newPhoto } = await setup();
    const shared = await newPhoto(owner.id);
    const personal = await newPhoto(owner.id);
    const partnerPersonal = await newPhoto(partner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [shared.id] });

    await expect(
      timelineAssetIds(timeline, ownerAuth, { library: SharedLibraryFilter.Personal }),
    ).resolves.toMatchObject({ id: [personal.id] });
    await expect(timelineAssetIds(timeline, ownerAuth, { library: SharedLibraryFilter.Shared })).resolves.toMatchObject(
      {
        id: [shared.id],
      },
    );
    await expect(
      timelineAssetIds(timeline, partnerAuth, { library: SharedLibraryFilter.Personal }),
    ).resolves.toMatchObject({ id: [partnerPersonal.id] });
    await expect(
      timelineAssetIds(timeline, partnerAuth, { library: SharedLibraryFilter.Shared }),
    ).resolves.toMatchObject({ id: [shared.id] });
  });

  it('should grant the other member access to shared photos only', async () => {
    const { sut, access, ownerAuth, partnerAuth, strangerAuth, owner, partner, newPhoto } = await setup();
    const shared = await newPhoto(owner.id);
    const personal = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [shared.id] });

    for (const permission of [
      Permission.AssetRead,
      Permission.AssetView,
      Permission.AssetUpdate,
      Permission.AssetShare,
    ]) {
      await expect(requireAccess(access, { auth: partnerAuth, permission, ids: [shared.id] })).resolves.toBeUndefined();
      await expect(requireAccess(access, { auth: partnerAuth, permission, ids: [personal.id] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(requireAccess(access, { auth: strangerAuth, permission, ids: [shared.id] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }

    await expect(
      requireAccess(access, { auth: partnerAuth, permission: Permission.AssetDelete, ids: [shared.id] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should share likes', async () => {
    const { sut, timeline, asset, ownerAuth, partnerAuth, owner, partner, newPhoto } = await setup();
    const shared = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [shared.id] });

    await asset.updateAll(partnerAuth, { ids: [shared.id], isFavorite: true });

    await expect(timelineAssetIds(timeline, ownerAuth)).resolves.toMatchObject({ isFavorite: [true] });
    await expect(timelineAssetIds(timeline, partnerAuth)).resolves.toMatchObject({ isFavorite: [true] });
    await expect(timelineAssetIds(timeline, partnerAuth, { isFavorite: true })).resolves.toMatchObject({
      id: [shared.id],
    });
    await expect(asset.get(partnerAuth, shared.id)).resolves.toMatchObject({ isFavorite: true, isShared: true });
  });

  it('should include shared photos in search', async () => {
    const { sut, search, ownerAuth, partnerAuth, owner, partner, newPhoto } = await setup();
    const shared = await newPhoto(owner.id);
    await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [shared.id] });

    const legacy = await search.searchMetadata(partnerAuth, { size: 100, withStacked: false });
    expect(legacy.assets.items.map(({ id }) => id)).toEqual([shared.id]);
    expect(legacy.assets.items[0]).toMatchObject({ isShared: true });

    const current = await search.searchMetadata(partnerAuth, { size: 100, filter: {} });
    expect(current.assets.items.map(({ id }) => id)).toEqual([shared.id]);

    await expect(search.getSearchSuggestions(partnerAuth, { type: 'city' as any })).resolves.toEqual(['Berlin']);
  });

  it('should never share locked photos', async () => {
    const { sut, timeline, ctx, ownerAuth, partnerAuth, owner, partner, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });

    await ctx.get(AssetRepository).update({ id: photo.id, visibility: AssetVisibility.Locked });

    await expect(timelineAssetIds(timeline, partnerAuth)).resolves.toMatchObject({ id: [] });
  });

  it("should remove unshared photos from the other member's albums", async () => {
    const { sut, ctx, ownerAuth, owner, partner, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });
    const { album: partnerAlbum } = await ctx.newAlbum({ ownerId: partner.id }, [photo.id]);
    const { album: ownerAlbum } = await ctx.newAlbum({ ownerId: owner.id }, [photo.id]);

    await sut.unshareAssets(ownerAuth, { ids: [photo.id] });

    const albums = ctx.get(AlbumRepository);
    await expect(albums.getAssetIds(partnerAlbum.id!, [photo.id])).resolves.toEqual(new Set());
    await expect(albums.getAssetIds(ownerAlbum.id!, [photo.id])).resolves.toEqual(new Set([photo.id]));
  });

  it('should keep unshared photos in albums the owner is a member of', async () => {
    const { sut, ctx, ownerAuth, owner, partner, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });
    const { album: jointAlbum } = await ctx.newAlbum({ ownerId: partner.id }, [photo.id]);
    await ctx.newAlbumUser({ albumId: jointAlbum.id!, userId: owner.id });
    const { album: partnerAlbum } = await ctx.newAlbum({ ownerId: partner.id }, [photo.id]);

    await expect(sut.getAdmin()).resolves.toMatchObject({ albumEntryCount: 1 });

    await sut.unshareAssets(ownerAuth, { ids: [photo.id] });

    const albums = ctx.get(AlbumRepository);
    await expect(albums.getAssetIds(jointAlbum.id!, [photo.id])).resolves.toEqual(new Set([photo.id]));
    await expect(albums.getAssetIds(partnerAlbum.id!, [photo.id])).resolves.toEqual(new Set());
  });

  it('should keep album entries the owner can still see when turning off', async () => {
    const { sut, ctx, ownerAuth, owner, partner, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });
    const { album: jointAlbum } = await ctx.newAlbum({ ownerId: partner.id }, [photo.id]);
    await ctx.newAlbumUser({ albumId: jointAlbum.id!, userId: owner.id, role: AlbumUserRole.Viewer });

    await sut.updateAdmin({ userIds: [] });

    await expect(ctx.get(AlbumRepository).getAssetIds(jointAlbum.id!, [photo.id])).resolves.toEqual(
      new Set([photo.id]),
    );
  });

  it('should turn off, keep the shared flags and restore them for the same pair', async () => {
    const { sut, ctx, timeline, ownerAuth, partnerAuth, owner, partner, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });
    const { album } = await ctx.newAlbum({ ownerId: partner.id }, [photo.id]);

    await expect(sut.getAdmin()).resolves.toMatchObject({ sharedAssetCount: 1, albumEntryCount: 1 });

    await sut.updateAdmin({ userIds: [] });

    await expect(timelineAssetIds(timeline, partnerAuth)).resolves.toMatchObject({ id: [] });
    await expect(ctx.get(AlbumRepository).getAssetIds(album.id!, [photo.id])).resolves.toEqual(new Set());
    await expect(ctx.get(SystemMetadataRepository).get(SystemMetadataKey.SharedLibrary)).resolves.toEqual({
      userIds: [],
      previousUserIds: [owner.id, partner.id],
    });

    await sut.updateAdmin({ userIds: [partner.id, owner.id] });

    await expect(timelineAssetIds(timeline, partnerAuth)).resolves.toMatchObject({ id: [photo.id] });
  });

  it('should clear the shared flags when a different pair is chosen', async () => {
    const { sut, timeline, ownerAuth, strangerAuth, owner, partner, stranger, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });

    await sut.updateAdmin({ userIds: [owner.id, stranger.id] });

    await expect(timelineAssetIds(timeline, strangerAuth)).resolves.toMatchObject({ id: [] });
    await expect(sut.getAdmin()).resolves.toMatchObject({ sharedAssetCount: 0 });
  });

  it('should let the other member trash and restore, but never delete permanently', async () => {
    const { sut, ctx, asset, trash, timeline, ownerAuth, partnerAuth, owner, partner, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });

    await expect(asset.deleteAll(partnerAuth, { ids: [photo.id], force: true })).rejects.toBeInstanceOf(
      BadRequestException,
    );

    await asset.deleteAll(partnerAuth, { ids: [photo.id] });

    const assets = ctx.get(AssetRepository);
    await expect(assets.getById(photo.id)).resolves.toMatchObject({ status: AssetStatus.Trashed });
    await expect(timelineAssetIds(timeline, ownerAuth, { isTrashed: true })).resolves.toMatchObject({ id: [photo.id] });
    await expect(timelineAssetIds(timeline, partnerAuth, { isTrashed: true })).resolves.toMatchObject({
      id: [photo.id],
    });

    const notifications = await ctx.get(NotificationRepository).search(owner.id, {});
    expect(notifications).toEqual([
      expect.objectContaining({ type: NotificationType.Custom, title: 'Moved to the trash' }),
    ]);

    await expect(trash.empty(partnerAuth)).resolves.toEqual({ count: 0 });
    await expect(assets.getById(photo.id)).resolves.toMatchObject({ status: AssetStatus.Trashed });

    await expect(trash.restore(partnerAuth)).resolves.toEqual({ count: 1 });
    await expect(assets.getById(photo.id)).resolves.toMatchObject({ status: AssetStatus.Active, deletedAt: null });
  });

  it('should let the other member add shared photos to their albums', async () => {
    const { sut, access, ctx, ownerAuth, partnerAuth, owner, partner, newPhoto } = await setup();
    const photo = await newPhoto(owner.id);
    await sut.updateAdmin({ userIds: [owner.id, partner.id] });
    await sut.shareAssets(ownerAuth, { ids: [photo.id] });
    const { album } = await ctx.newAlbum({ ownerId: partner.id });

    await expect(
      requireAccess(access, { auth: partnerAuth, permission: Permission.AlbumAssetCreate, ids: [album.id!] }),
    ).resolves.toBeUndefined();
    await expect(
      requireAccess(access, { auth: partnerAuth, permission: Permission.AssetShare, ids: [photo.id] }),
    ).resolves.toBeUndefined();
  });
});
