import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { sharedLibraryManager } from '#lib/managers/shared-library-manager.svelte.ts';
import { getAssetBulkActions } from '#lib/services/asset.service.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import type { Mock } from '#test/unit/mocks/mock.ts';
import { modalManager, toastManager, type ActionItem } from '@immich/ui';
import { expect, vi } from 'vitest';

const [me, partner] = [factory.user(), factory.user({ name: 'Lena' })];

const run = (action: ActionItem) => {
  if (!action.onAction) {
    throw new Error(`${action.title} has no action`);
  }
  return action.onAction({ action, event: new Event('click') });
};

const setup = async (api: Mock['api']) => {
  authManager.setUser(me);
  authManager.setPreferences(factory.preferences());
  api.on({
    getSharedLibrary: () => ({ json: { isEnabled: true, partner } }),
    addSharedLibraryAssets: () => ({ status: 204 }),
    removeSharedLibraryAssets: () => ({ status: 204 }),
  });
  await sharedLibraryManager.load(true);
  return getAssetBulkActions(await getFormatter());
};

test('moves only own items of a mixed selection to the Shared Library', async ({ api }) => {
  const actions = await setup(api);
  const toast = vi.spyOn(toastManager, 'primary');
  const mine = factory.timelineAsset({ ownerId: me.id, isShared: false });
  const alreadyShared = factory.timelineAsset({ ownerId: me.id, isShared: true });
  const hers = [
    factory.timelineAsset({ ownerId: partner.id, isShared: false }),
    factory.timelineAsset({ ownerId: partner.id, isShared: true }),
  ];
  assetMultiSelectManager.selectAssets([mine, alreadyShared, ...hers]);

  expect(assetMultiSelectManager.isAllUserOwned).toBe(false);
  expect(actions.MoveToSharedLibrary.$if?.()).toBe(true);

  await run(actions.MoveToSharedLibrary);

  expect(api.addSharedLibraryAssets).toHaveBeenCalledWith({ body: { ids: [mine.id] } });
  expect(toast).toHaveBeenCalledWith(
    { title: 'moved_to_shared_library_count', description: 'shared_library_skipped_partner_items' },
    { timeout: 6000 },
  );
  expect(assetMultiSelectManager.selectionActive).toBe(false);
});

test('hides the move action when the selection has no own items to move', async ({ api }) => {
  const actions = await setup(api);
  assetMultiSelectManager.selectAssets([factory.timelineAsset({ ownerId: partner.id, isShared: false })]);

  expect(actions.MoveToSharedLibrary.$if?.()).toBe(false);
  expect(actions.MoveToPersonalLibrary.$if?.()).toBe(false);
});

test('moves only own shared items of a mixed selection back to the Personal Library', async ({ api }) => {
  const actions = await setup(api);
  vi.spyOn(modalManager, 'showDialog').mockResolvedValue(true as never);
  const mine = factory.timelineAsset({ ownerId: me.id, isShared: true });
  assetMultiSelectManager.selectAssets([
    mine,
    factory.timelineAsset({ ownerId: me.id, isShared: false }),
    factory.timelineAsset({ ownerId: partner.id, isShared: true }),
  ]);

  await run(actions.MoveToPersonalLibrary);

  expect(api.removeSharedLibraryAssets).toHaveBeenCalledWith({ body: { ids: [mine.id] } });
});

test('sends large selections in chunks', async ({ api }) => {
  const actions = await setup(api);
  const assets = Array.from({ length: 2500 }, () => factory.timelineAsset({ ownerId: me.id, isShared: false }));
  assetMultiSelectManager.selectAssets(assets);

  await run(actions.MoveToSharedLibrary);

  const ids = assets.map(({ id }) => id);
  expect(api.addSharedLibraryAssets).toHaveBeenCalledWith({ body: { ids: ids.slice(0, 1000) } });
  expect(api.addSharedLibraryAssets).toHaveBeenCalledWith({ body: { ids: ids.slice(1000, 2000) } });
  expect(api.addSharedLibraryAssets).toHaveBeenCalledWith({ body: { ids: ids.slice(2000) } });
});
