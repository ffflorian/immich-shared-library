<script lang="ts">
  import { SharedLibraryFilter } from '@immich/sdk';
  import { IconButton } from '@immich/ui';
  import { mdiAccountMultipleOutline, mdiAccountOutline, mdiImageMultipleOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  type Props = {
    value: SharedLibraryFilter;
  };

  let { value = $bindable() }: Props = $props();

  const filters = $derived([
    { value: SharedLibraryFilter.Both, label: $t('both_libraries'), icon: mdiImageMultipleOutline },
    { value: SharedLibraryFilter.Personal, label: $t('personal_library'), icon: mdiAccountOutline },
    { value: SharedLibraryFilter.Shared, label: $t('shared_library'), icon: mdiAccountMultipleOutline },
  ]);
  const activeLabel = $derived(
    value === SharedLibraryFilter.Both ? undefined : filters.find((filter) => filter.value === value)?.label,
  );
</script>

<div
  class="pointer-events-auto flex items-center gap-0.5 rounded-full border border-gray-200 bg-light/90 p-1 shadow-md backdrop-blur-sm dark:border-gray-700"
  role="group"
  aria-label={$t('library')}
  data-testid="library-filter"
>
  {#each filters as filter (filter.value)}
    {const isActive = $derived(value === filter.value)}
    <IconButton
      icon={filter.icon}
      size="small"
      shape="round"
      color={isActive ? 'primary' : 'secondary'}
      variant={isActive ? 'filled' : 'ghost'}
      aria-label={filter.label}
      aria-pressed={isActive}
      onclick={() => (value = filter.value)}
    />
  {/each}
  {#if activeLabel}
    <span class="ps-1 pe-2 text-xs font-medium whitespace-nowrap text-dark" data-testid="library-filter-label">
      {activeLabel}
    </span>
  {/if}
</div>
