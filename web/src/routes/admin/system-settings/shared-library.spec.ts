import { Route } from '#lib/route.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { expect } from 'vitest';
import { page } from 'vitest/browser';
import Page from './+page.svelte';
import { load } from './+page.ts';

const alice = factory.user({ name: 'Alice', email: 'alice@example.com' });
const bob = factory.user({ name: 'Bob', email: 'bob@example.com' });

test('turns the Shared Library on for two users', async ({ api, router, render, settle, app }) => {
  api.on({
    searchUsersAdmin: () => ({ json: [alice, bob] }),
    updateSharedLibraryConfig: () => ({ json: { users: [alice, bob], sharedAssetCount: 0, albumEntryCount: 0 } }),
  });
  await router.goto(Route.systemSettings());
  await render(Page, load);
  await app.admin.settings.open('admin.shared_library_settings');
  await settle();

  await expect.element(page.getByText('shared_library_status_disabled')).toBeVisible();
  await page.getByLabelText('shared_library_first_member').selectOptions(alice.id);
  await page.getByLabelText('shared_library_second_member').selectOptions(bob.id);
  await page.getByRole('button', { name: 'save', exact: true }).click();
  await settle();

  expect(api.updateSharedLibraryConfig).toHaveBeenCalledWith({ body: { userIds: [alice.id, bob.id] } });
  await expect.element(page.getByText('shared_library_status_enabled')).toBeVisible();
});

test('does not save the same user twice', async ({ api, router, render, settle, app }) => {
  api.on({ searchUsersAdmin: () => ({ json: [alice, bob] }) });
  await router.goto(Route.systemSettings());
  await render(Page, load);
  await app.admin.settings.open('admin.shared_library_settings');
  await settle();

  await page.getByLabelText('shared_library_first_member').selectOptions(alice.id);
  await page.getByLabelText('shared_library_second_member').selectOptions(alice.id);

  await expect.element(page.getByRole('button', { name: 'save', exact: true })).toBeDisabled();
});
