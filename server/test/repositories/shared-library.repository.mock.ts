import { Mocked, vitest } from 'vitest';
import { SharedLibraryRepository } from 'src/repositories/shared-library.repository.js';
import type { RepositoryInterface } from 'src/types.js';

export const newSharedLibraryRepositoryMock = (): Mocked<RepositoryInterface<SharedLibraryRepository>> => {
  return {
    getRelatedAssetIds: vitest.fn().mockResolvedValue([]),
    share: vitest.fn(),
    unshare: vitest.fn(),
    unshareAll: vitest.fn().mockResolvedValue(0),
    removeFromAlbumsOwnedBy: vitest.fn().mockResolvedValue(0),
    removeFromOtherMembersAlbums: vitest.fn().mockResolvedValue(0),
    countOtherMembersAlbumEntries: vitest.fn().mockResolvedValue(0),
    countSharedAssets: vitest.fn().mockResolvedValue(0),
    getVisibleAssetIds: vitest.fn().mockResolvedValue(new Set()),
    getOwners: vitest.fn().mockResolvedValue([]),
  };
};
