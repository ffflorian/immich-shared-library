import { BadRequestException, Injectable } from '@nestjs/common';
import { BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import { mapAsset } from 'src/dtos/asset-response.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import {
  SharedLibraryAdminResponseDto,
  SharedLibraryAdminUpdateDto,
  SharedLibraryResponseDto,
} from 'src/dtos/shared-library.dto.js';
import { mapUser } from 'src/dtos/user.dto.js';
import { AssetVisibility, SystemMetadataKey } from 'src/enum.js';
import { BaseService } from 'src/services/base.service.js';
import { SharedLibraryMembers } from 'src/types.js';

const asAuth = (userId: string) => ({ user: { id: userId } }) as AuthDto;

const isSamePair = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

@Injectable()
export class SharedLibraryService extends BaseService {
  async get(auth: AuthDto): Promise<SharedLibraryResponseDto> {
    const partnerId = await this.getPartnerId(auth.user.id);
    if (!partnerId) {
      return { isEnabled: false };
    }

    const partner = await this.userRepository.get(partnerId, { withDeleted: false });
    if (!partner) {
      return { isEnabled: false };
    }

    return { isEnabled: true, partner: mapUser(partner) };
  }

  async shareAssets(auth: AuthDto, dto: BulkIdsDto): Promise<void> {
    const partnerId = await this.requirePartnerId(auth.user.id);
    await this.requireOwnership(auth, dto.ids);

    const assetIds = await this.sharedLibraryRepository.getRelatedAssetIds(auth.user.id, dto.ids);
    await this.sharedLibraryRepository.share(assetIds);

    await this.notifyShared(auth.user.id, partnerId, assetIds);
  }

  async unshareAssets(auth: AuthDto, dto: BulkIdsDto): Promise<void> {
    await this.requireOwnership(auth, dto.ids);

    const assetIds = await this.sharedLibraryRepository.getRelatedAssetIds(auth.user.id, dto.ids);
    await this.sharedLibraryRepository.unshare(assetIds);

    const partnerId = await this.getPartnerId(auth.user.id);
    if (partnerId) {
      const removed = await this.sharedLibraryRepository.removeFromAlbumsOwnedBy(assetIds, partnerId);
      if (removed > 0) {
        await this.albumRepository.updateThumbnails();
      }
    }

    await this.notifyUnshared(auth.user.id, partnerId, assetIds);
  }

  async getAdmin(): Promise<SharedLibraryAdminResponseDto> {
    const { userIds } = await this.getMembers();
    const users = [];
    for (const userId of userIds) {
      const user = await this.userRepository.get(userId, { withDeleted: false });
      if (user) {
        users.push(mapUser(user));
      }
    }

    const [sharedAssetCount, albumEntryCount] = await Promise.all([
      this.sharedLibraryRepository.countSharedAssets(userIds),
      this.sharedLibraryRepository.countOtherMembersAlbumEntries(userIds),
    ]);

    return { users, sharedAssetCount, albumEntryCount };
  }

  async updateAdmin(dto: SharedLibraryAdminUpdateDto): Promise<SharedLibraryAdminResponseDto> {
    const next = dto.userIds;
    for (const userId of next) {
      const user = await this.userRepository.get(userId, { withDeleted: false });
      if (!user) {
        throw new BadRequestException(`User ${userId} not found`);
      }
    }

    const current = await this.getMembers();
    const previous = current.userIds.length > 0 ? current.userIds : (current.previousUserIds ?? []);

    let removedAlbumEntries = 0;
    if (current.userIds.length > 0 && !isSamePair(current.userIds, next)) {
      removedAlbumEntries = await this.sharedLibraryRepository.removeFromOtherMembersAlbums(current.userIds);
    }

    if (next.length > 0 && !isSamePair(previous, next)) {
      await this.sharedLibraryRepository.unshareAll();
    }

    const members: SharedLibraryMembers =
      next.length > 0 ? { userIds: next } : { userIds: [], previousUserIds: previous };
    await this.systemMetadataRepository.set(SystemMetadataKey.SharedLibrary, members);

    if (!isSamePair(current.userIds, next)) {
      await this.sessionRepository.requireSyncReset([...new Set([...current.userIds, ...next])]);
    }

    if (removedAlbumEntries > 0) {
      await this.albumRepository.updateThumbnails();
    }

    return this.getAdmin();
  }

  private async getMembers(): Promise<SharedLibraryMembers> {
    const members = await this.systemMetadataRepository.get(SystemMetadataKey.SharedLibrary);
    return { userIds: members?.userIds ?? [], previousUserIds: members?.previousUserIds };
  }

  private async getPartnerId(userId: string): Promise<string | undefined> {
    const { userIds } = await this.getMembers();
    if (!userIds.includes(userId)) {
      return undefined;
    }

    return userIds.find((id) => id !== userId);
  }

  private async requirePartnerId(userId: string): Promise<string> {
    const partnerId = await this.getPartnerId(userId);
    if (!partnerId) {
      throw new BadRequestException('The Shared Library is not enabled for this user');
    }

    return partnerId;
  }

  private async requireOwnership(auth: AuthDto, ids: string[]) {
    const requested = new Set(ids);
    const owned = await this.accessRepository.asset.checkOwnerAccess(auth.user.id, requested, false);
    if (owned.size !== requested.size) {
      throw new BadRequestException('Only the owner can add assets to or remove them from the Shared Library');
    }
  }

  private async notifyShared(ownerId: string, partnerId: string, assetIds: string[]) {
    const assets = await this.assetRepository.getByIds(assetIds);
    const sharedAssetIds = new Set(assetIds);
    for (const asset of assets) {
      if (asset.visibility === AssetVisibility.Hidden) {
        continue;
      }

      this.websocketRepository.clientSend(
        'on_asset_update',
        ownerId,
        mapAsset(asset, { auth: asAuth(ownerId), sharedLibraryAssetIds: sharedAssetIds }),
      );

      if (asset.visibility === AssetVisibility.Timeline && !asset.deletedAt) {
        this.websocketRepository.clientSend(
          'on_upload_success',
          partnerId,
          mapAsset(asset, { auth: asAuth(partnerId), sharedLibraryAssetIds: sharedAssetIds }),
        );
      }
    }
  }

  private async notifyUnshared(ownerId: string, partnerId: string | undefined, assetIds: string[]) {
    const assets = await this.assetRepository.getByIds(assetIds);
    const sharedAssetIds = new Set<string>();
    for (const asset of assets) {
      if (asset.visibility !== AssetVisibility.Hidden) {
        this.websocketRepository.clientSend(
          'on_asset_update',
          ownerId,
          mapAsset(asset, { auth: asAuth(ownerId), sharedLibraryAssetIds: sharedAssetIds }),
        );
      }
    }

    if (partnerId) {
      this.websocketRepository.clientSend('on_asset_trash', partnerId, assetIds);
    }
  }
}
