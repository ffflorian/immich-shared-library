import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import { AssetVisibility, getSharedLibrary, type SharedLibraryResponseDto, type UserResponseDto } from '@immich/sdk';

type SharedLibraryAsset = Pick<TimelineAsset, 'ownerId' | 'isTrashed' | 'visibility'> & { isShared?: boolean };

class SharedLibraryManager {
  #value = $state<SharedLibraryResponseDto>({ isEnabled: false });
  #loadedFor?: string;

  constructor() {
    eventManager.on({
      AuthLogout: () => this.reset(),
      SharedLibraryUpdate: () => void this.load(true),
    });
  }

  get isEnabled() {
    return this.#value.isEnabled;
  }

  get partner(): UserResponseDto | undefined {
    return this.#value.partner;
  }

  async load(force = false) {
    if (!authManager.authenticated) {
      this.reset();
      return;
    }

    if (!force && this.#loadedFor === authManager.user.id) {
      return;
    }

    this.#loadedFor = authManager.user.id;
    try {
      this.#value = await getSharedLibrary();
    } catch {
      this.#value = { isEnabled: false };
    }
  }

  reset() {
    this.#loadedFor = undefined;
    this.#value = { isEnabled: false };
  }

  isOwner(asset: Pick<TimelineAsset, 'ownerId'>) {
    return authManager.authenticated && asset.ownerId === authManager.user.id;
  }

  canEditAsset(asset: SharedLibraryAsset) {
    return this.isOwner(asset) || !!asset.isShared;
  }

  isInPersonalLibrary(asset: Pick<SharedLibraryAsset, 'ownerId' | 'isShared'>) {
    return this.isEnabled && this.isOwner(asset) && asset.isShared === false;
  }

  canDeletePermanently(asset: Pick<TimelineAsset, 'ownerId'>) {
    return this.isOwner(asset);
  }

  canMoveToSharedLibrary(asset: SharedLibraryAsset) {
    return (
      this.isEnabled &&
      this.isOwner(asset) &&
      !asset.isShared &&
      !asset.isTrashed &&
      asset.visibility !== AssetVisibility.Locked
    );
  }

  canMoveToPersonalLibrary(asset: SharedLibraryAsset) {
    return this.isOwner(asset) && !!asset.isShared;
  }

  getOwnerName(asset: Pick<TimelineAsset, 'ownerId'>) {
    if (this.isOwner(asset)) {
      return undefined;
    }

    return this.partner?.id === asset.ownerId ? this.partner.name : undefined;
  }
}

export const sharedLibraryManager = new SharedLibraryManager();
