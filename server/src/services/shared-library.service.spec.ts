import { BadRequestException } from '@nestjs/common';
import { AssetVisibility, SystemMetadataKey } from 'src/enum.js';
import { SharedLibraryService } from 'src/services/shared-library.service.js';
import { AssetFactory } from 'test/factories/asset.factory.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { UserFactory } from 'test/factories/user.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

describe(SharedLibraryService.name, () => {
  let sut: SharedLibraryService;
  let mocks: ServiceMocks;

  const owner = UserFactory.create();
  const partner = UserFactory.create();
  const stranger = UserFactory.create();
  const ownerAuth = AuthFactory.create({ id: owner.id });
  const strangerAuth = AuthFactory.create({ id: stranger.id });

  const withMembers = (userIds: string[], previousUserIds?: string[]) =>
    mocks.systemMetadata.get.mockResolvedValue({ userIds, previousUserIds });

  beforeEach(() => {
    ({ sut, mocks } = newTestService(SharedLibraryService));
  });

  it('should work', () => {
    expect(sut).toBeDefined();
  });

  describe('get', () => {
    it('should be disabled without members', async () => {
      mocks.systemMetadata.get.mockResolvedValue(null);

      await expect(sut.get(ownerAuth)).resolves.toEqual({ isEnabled: false });
    });

    it('should be disabled for users that are not members', async () => {
      withMembers([owner.id, partner.id]);

      await expect(sut.get(strangerAuth)).resolves.toEqual({ isEnabled: false });
    });

    it('should return the other member', async () => {
      withMembers([owner.id, partner.id]);
      mocks.user.get.mockResolvedValue(partner);

      await expect(sut.get(ownerAuth)).resolves.toEqual({
        isEnabled: true,
        partner: expect.objectContaining({ id: partner.id }),
      });
      expect(mocks.user.get).toHaveBeenCalledWith(partner.id, { withDeleted: false });
    });

    it('should be disabled when the other member was deleted', async () => {
      withMembers([owner.id, partner.id]);
      mocks.user.get.mockResolvedValue(void 0);

      await expect(sut.get(ownerAuth)).resolves.toEqual({ isEnabled: false });
    });
  });

  describe('shareAssets', () => {
    it('should require an active Shared Library', async () => {
      withMembers([]);

      await expect(sut.shareAssets(ownerAuth, { ids: ['asset-1'] })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.sharedLibrary.share).not.toHaveBeenCalled();
    });

    it('should only share assets the user owns', async () => {
      withMembers([owner.id, partner.id]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set(['asset-1']));

      await expect(sut.shareAssets(ownerAuth, { ids: ['asset-1', 'asset-2'] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mocks.access.asset.checkOwnerAccess).toHaveBeenCalledWith(
        owner.id,
        new Set(['asset-1', 'asset-2']),
        false,
      );
      expect(mocks.sharedLibrary.share).not.toHaveBeenCalled();
    });

    it('should share the assets together with live photo videos and stacks', async () => {
      const asset = AssetFactory.create({ ownerId: owner.id });
      const motion = AssetFactory.create({ ownerId: owner.id, visibility: AssetVisibility.Hidden });
      withMembers([owner.id, partner.id]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.sharedLibrary.getRelatedAssetIds.mockResolvedValue([asset.id, motion.id]);
      mocks.asset.getByIds.mockResolvedValue([asset, motion] as any);

      await sut.shareAssets(ownerAuth, { ids: [asset.id] });

      expect(mocks.sharedLibrary.getRelatedAssetIds).toHaveBeenCalledWith(owner.id, [asset.id]);
      expect(mocks.sharedLibrary.share).toHaveBeenCalledWith([asset.id, motion.id]);
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_asset_update',
        owner.id,
        expect.objectContaining({ id: asset.id, isShared: true }),
      );
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_upload_success',
        partner.id,
        expect.objectContaining({ id: asset.id, isShared: true }),
      );
      expect(mocks.websocket.clientSend).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ id: motion.id }),
      );
    });
  });

  describe('unshareAssets', () => {
    it('should only unshare assets the user owns', async () => {
      withMembers([owner.id, partner.id]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set());

      await expect(sut.unshareAssets(ownerAuth, { ids: ['asset-1'] })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.sharedLibrary.unshare).not.toHaveBeenCalled();
    });

    it("should unshare the assets and remove them from the other member's albums", async () => {
      const asset = AssetFactory.create({ ownerId: owner.id });
      withMembers([owner.id, partner.id]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.sharedLibrary.getRelatedAssetIds.mockResolvedValue([asset.id]);
      mocks.sharedLibrary.removeFromAlbumsOwnedBy.mockResolvedValue(1);
      mocks.asset.getByIds.mockResolvedValue([asset] as any);

      await sut.unshareAssets(ownerAuth, { ids: [asset.id] });

      expect(mocks.sharedLibrary.unshare).toHaveBeenCalledWith([asset.id]);
      expect(mocks.sharedLibrary.removeFromAlbumsOwnedBy).toHaveBeenCalledWith([asset.id], partner.id);
      expect(mocks.album.updateThumbnails).toHaveBeenCalled();
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith('on_asset_trash', partner.id, [asset.id]);
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_asset_update',
        owner.id,
        expect.objectContaining({ id: asset.id, isShared: false }),
      );
    });

    it('should still unshare when the Shared Library is turned off', async () => {
      withMembers([], [owner.id, partner.id]);
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set(['asset-1']));
      mocks.sharedLibrary.getRelatedAssetIds.mockResolvedValue(['asset-1']);
      mocks.asset.getByIds.mockResolvedValue([]);

      await sut.unshareAssets(ownerAuth, { ids: ['asset-1'] });

      expect(mocks.sharedLibrary.unshare).toHaveBeenCalledWith(['asset-1']);
      expect(mocks.sharedLibrary.removeFromAlbumsOwnedBy).not.toHaveBeenCalled();
    });
  });

  describe('updateAdmin', () => {
    beforeEach(() => {
      mocks.session.requireSyncReset.mockResolvedValue();
    });

    it('should reject unknown users', async () => {
      mocks.user.get.mockResolvedValue(void 0);

      await expect(sut.updateAdmin({ userIds: [owner.id, partner.id] })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.systemMetadata.set).not.toHaveBeenCalled();
    });

    it('should turn the Shared Library on for a new pair without stale shared assets', async () => {
      mocks.systemMetadata.get.mockResolvedValue(null);
      mocks.user.get.mockResolvedValue(owner);

      await sut.updateAdmin({ userIds: [owner.id, partner.id] });

      expect(mocks.sharedLibrary.removeFromOtherMembersAlbums).not.toHaveBeenCalled();
      expect(mocks.sharedLibrary.unshareAll).toHaveBeenCalled();
      expect(mocks.systemMetadata.set).toHaveBeenCalledWith(SystemMetadataKey.SharedLibrary, {
        userIds: [owner.id, partner.id],
      });
    });

    it('should turn it off, remove album entries and keep the shared assets', async () => {
      withMembers([owner.id, partner.id]);
      mocks.sharedLibrary.removeFromOtherMembersAlbums.mockResolvedValue(3);

      await sut.updateAdmin({ userIds: [] });

      expect(mocks.sharedLibrary.removeFromOtherMembersAlbums).toHaveBeenCalledWith([owner.id, partner.id]);
      expect(mocks.album.updateThumbnails).toHaveBeenCalled();
      expect(mocks.sharedLibrary.unshareAll).not.toHaveBeenCalled();
      expect(mocks.systemMetadata.set).toHaveBeenCalledWith(SystemMetadataKey.SharedLibrary, {
        userIds: [],
        previousUserIds: [owner.id, partner.id],
      });
      expect(mocks.session.requireSyncReset).toHaveBeenCalledWith([owner.id, partner.id]);
    });

    it('should restore the shared assets when the same pair is turned on again', async () => {
      withMembers([], [owner.id, partner.id]);
      mocks.user.get.mockResolvedValue(owner);

      await sut.updateAdmin({ userIds: [partner.id, owner.id] });

      expect(mocks.sharedLibrary.unshareAll).not.toHaveBeenCalled();
      expect(mocks.systemMetadata.set).toHaveBeenCalledWith(SystemMetadataKey.SharedLibrary, {
        userIds: [partner.id, owner.id],
      });
    });

    it('should clear all shared assets when a different pair is chosen', async () => {
      withMembers([owner.id, partner.id]);
      mocks.user.get.mockResolvedValue(owner);

      await sut.updateAdmin({ userIds: [owner.id, stranger.id] });

      expect(mocks.sharedLibrary.removeFromOtherMembersAlbums).toHaveBeenCalledWith([owner.id, partner.id]);
      expect(mocks.sharedLibrary.unshareAll).toHaveBeenCalled();
      expect(mocks.systemMetadata.set).toHaveBeenCalledWith(SystemMetadataKey.SharedLibrary, {
        userIds: [owner.id, stranger.id],
      });
    });

    it('should clear all shared assets when a different pair is chosen after turning it off', async () => {
      withMembers([], [owner.id, partner.id]);
      mocks.user.get.mockResolvedValue(owner);

      await sut.updateAdmin({ userIds: [owner.id, stranger.id] });

      expect(mocks.sharedLibrary.removeFromOtherMembersAlbums).not.toHaveBeenCalled();
      expect(mocks.sharedLibrary.unshareAll).toHaveBeenCalled();
    });

    it('should do nothing when the same pair is saved again', async () => {
      withMembers([owner.id, partner.id]);
      mocks.user.get.mockResolvedValue(owner);

      await sut.updateAdmin({ userIds: [owner.id, partner.id] });

      expect(mocks.sharedLibrary.removeFromOtherMembersAlbums).not.toHaveBeenCalled();
      expect(mocks.sharedLibrary.unshareAll).not.toHaveBeenCalled();
    });
  });

  describe('getAdmin', () => {
    it('should return the members and counts', async () => {
      withMembers([owner.id, partner.id]);
      mocks.user.get.mockResolvedValueOnce(owner).mockResolvedValueOnce(partner);
      mocks.sharedLibrary.countSharedAssets.mockResolvedValue(5);
      mocks.sharedLibrary.countOtherMembersAlbumEntries.mockResolvedValue(2);

      await expect(sut.getAdmin()).resolves.toEqual({
        users: [expect.objectContaining({ id: owner.id }), expect.objectContaining({ id: partner.id })],
        sharedAssetCount: 5,
        albumEntryCount: 2,
      });
    });
  });
});
