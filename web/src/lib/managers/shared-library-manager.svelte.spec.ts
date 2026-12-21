import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { sharedLibraryManager } from '#lib/managers/shared-library-manager.svelte.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { AssetVisibility } from '@immich/sdk';
import { expect } from 'vitest';

const [me, partner, stranger] = [factory.user(), factory.user(), factory.user()];

const signIn = () => {
  authManager.setUser(me);
  authManager.setPreferences(factory.preferences());
};

test('is disabled when the user is not a member', async () => {
  signIn();

  await sharedLibraryManager.load(true);

  expect(sharedLibraryManager.isEnabled).toBe(false);
  expect(sharedLibraryManager.canMoveToSharedLibrary(factory.timelineAsset({ ownerId: me.id }))).toBe(false);
});

test('only allows editing own assets and assets shared with the user', async ({ api }) => {
  signIn();
  api.on({ getSharedLibrary: () => ({ json: { isEnabled: true, partner } }) });

  await sharedLibraryManager.load(true);

  expect(sharedLibraryManager.isEnabled).toBe(true);
  expect(sharedLibraryManager.partner?.id).toBe(partner.id);
  expect(sharedLibraryManager.canEditAsset(factory.timelineAsset({ ownerId: me.id }))).toBe(true);
  expect(sharedLibraryManager.canEditAsset(factory.timelineAsset({ ownerId: partner.id, isShared: true }))).toBe(true);
  expect(sharedLibraryManager.canEditAsset(factory.timelineAsset({ ownerId: partner.id, isShared: false }))).toBe(
    false,
  );
  expect(sharedLibraryManager.canEditAsset(factory.timelineAsset({ ownerId: stranger.id }))).toBe(false);
});

test('only lets the owner delete permanently and move assets between libraries', async ({ api }) => {
  signIn();
  api.on({ getSharedLibrary: () => ({ json: { isEnabled: true, partner } }) });
  await sharedLibraryManager.load(true);

  const own = factory.timelineAsset({ ownerId: me.id, isShared: false });
  const ownShared = factory.timelineAsset({ ownerId: me.id, isShared: true });
  const partnerShared = factory.timelineAsset({ ownerId: partner.id, isShared: true });
  const ownLocked = factory.timelineAsset({ ownerId: me.id, visibility: AssetVisibility.Locked });

  expect(sharedLibraryManager.canDeletePermanently(own)).toBe(true);
  expect(sharedLibraryManager.canDeletePermanently(partnerShared)).toBe(false);

  expect(sharedLibraryManager.canMoveToSharedLibrary(own)).toBe(true);
  expect(sharedLibraryManager.canMoveToSharedLibrary(ownShared)).toBe(false);
  expect(sharedLibraryManager.canMoveToSharedLibrary(ownLocked)).toBe(false);
  expect(sharedLibraryManager.canMoveToSharedLibrary(partnerShared)).toBe(false);

  expect(sharedLibraryManager.canMoveToPersonalLibrary(ownShared)).toBe(true);
  expect(sharedLibraryManager.canMoveToPersonalLibrary(partnerShared)).toBe(false);
});

test('only marks own unshared assets as in the Personal Library while the Shared Library is enabled', async ({
  api,
}) => {
  signIn();
  const own = factory.timelineAsset({ ownerId: me.id, isShared: false });

  await sharedLibraryManager.load(true);
  expect(sharedLibraryManager.isInPersonalLibrary(own)).toBe(false);

  api.on({ getSharedLibrary: () => ({ json: { isEnabled: true, partner } }) });
  await sharedLibraryManager.load(true);

  expect(sharedLibraryManager.isInPersonalLibrary(own)).toBe(true);
  expect(sharedLibraryManager.isInPersonalLibrary(factory.timelineAsset({ ownerId: me.id, isShared: true }))).toBe(
    false,
  );
  expect(sharedLibraryManager.isInPersonalLibrary(factory.timelineAsset({ ownerId: me.id, isShared: undefined }))).toBe(
    false,
  );
  expect(
    sharedLibraryManager.isInPersonalLibrary(factory.timelineAsset({ ownerId: partner.id, isShared: false })),
  ).toBe(false);
});
