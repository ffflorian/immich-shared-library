import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { expect } from 'vitest';
import { page } from 'vitest/browser';
import Page from './+page.svelte';
import { load } from './+page.ts';

test('hides the library filter without a Shared Library', async ({ render, settle }) => {
  await render(Page, load);
  await settle();

  await expect.element(page.getByTestId('library-filter')).not.toBeInTheDocument();
});

test('filters the timeline by library', async ({ api, render, settle }) => {
  api.on({ getSharedLibrary: () => ({ json: { isEnabled: true, partner: factory.user() } }) });
  await render(Page, load);
  await settle();

  await expect.element(page.getByTestId('library-filter')).toBeVisible();
  await expect.element(page.getByTestId('library-filter-label')).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'shared_library', exact: true }).click();
  await settle();

  expect(api.getTimeBuckets.calls.at(-1)?.params).toMatchObject({ library: 'shared' });
  await expect
    .element(page.getByRole('button', { name: 'shared_library', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
  await expect.element(page.getByTestId('library-filter-label')).toHaveTextContent('shared_library');
});
