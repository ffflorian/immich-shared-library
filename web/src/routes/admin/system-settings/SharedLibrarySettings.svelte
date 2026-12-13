<script lang="ts">
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import {
    getSharedLibraryConfig,
    searchUsersAdmin,
    updateSharedLibraryConfig,
    type SharedLibraryAdminResponseDto,
    type UserAdminResponseDto,
  } from '@immich/sdk';
  import { Button, LoadingSpinner, Text, modalManager, toastManager } from '@immich/ui';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { fade } from 'svelte/transition';
  import SettingSelect from './SettingSelect.svelte';

  let users = $state<UserAdminResponseDto[]>([]);
  let current = $state<SharedLibraryAdminResponseDto>();
  let firstUserId = $state('');
  let secondUserId = $state('');
  let saving = $state(false);

  const currentIds = $derived(current?.users.map(({ id }) => id) ?? []);
  const isEnabled = $derived(currentIds.length === 2);
  const selectedIds = $derived([firstUserId, secondUserId].filter(Boolean));
  const isValidPair = $derived(selectedIds.length === 2 && firstUserId !== secondUserId);
  const isSamePair = $derived(
    isValidPair && currentIds.length === 2 && selectedIds.every((id) => currentIds.includes(id)),
  );
  const userOptions = $derived([
    { value: '', text: $t('shared_library_select_user') },
    ...users.map((user) => ({ value: user.id, text: `${user.name} (${user.email})` })),
  ]);

  const applyResponse = (response: SharedLibraryAdminResponseDto) => {
    current = response;
    [firstUserId = '', secondUserId = ''] = response.users.map(({ id }) => id);
  };

  onMount(async () => {
    try {
      const [allUsers, config] = await Promise.all([
        searchUsersAdmin({ withDeleted: false }),
        getSharedLibraryConfig(),
      ]);
      users = allUsers;
      applyResponse(config);
    } catch (error) {
      handleError(error, $t('errors.unable_to_load_shared_library'));
    }
  });

  const save = async (userIds: string[]) => {
    saving = true;
    try {
      applyResponse(await updateSharedLibraryConfig({ sharedLibraryAdminUpdateDto: { userIds } }));
      eventManager.emit('SharedLibraryUpdate');
      toastManager.primary($t(userIds.length > 0 ? 'shared_library_enabled' : 'shared_library_disabled'));
    } catch (error) {
      handleError(error, $t('errors.unable_to_update_shared_library'));
    } finally {
      saving = false;
    }
  };

  const handleSave = async () => {
    if (!isValidPair || isSamePair) {
      return;
    }

    if (isEnabled) {
      const confirmed = await modalManager.showDialog({
        title: $t('shared_library_change_members'),
        prompt: $t('shared_library_change_members_confirmation', {
          values: { assets: current?.sharedAssetCount ?? 0, albums: current?.albumEntryCount ?? 0 },
        }),
        confirmText: $t('save'),
      });
      if (!confirmed) {
        return;
      }
    }

    await save(selectedIds);
  };

  const handleTurnOff = async () => {
    const confirmed = await modalManager.showDialog({
      title: $t('shared_library_turn_off'),
      prompt: $t('shared_library_turn_off_confirmation', {
        values: { albums: current?.albumEntryCount ?? 0 },
      }),
      confirmText: $t('shared_library_turn_off'),
    });
    if (!confirmed) {
      return;
    }

    await save([]);
  };
</script>

<div in:fade={{ duration: 500 }} data-testid="shared-library-settings">
  {#if current}
    <div class="ms-4 mt-4 flex flex-col gap-4">
      <Text size="small" color="muted">{$t('shared_library_settings_explanation')}</Text>

      {#if isEnabled}
        <Text size="small">
          {$t('shared_library_status_enabled', {
            values: {
              first: current.users[0].name,
              second: current.users[1].name,
              count: current.sharedAssetCount,
            },
          })}
        </Text>
      {:else}
        <Text size="small">{$t('shared_library_status_disabled')}</Text>
      {/if}

      <SettingSelect
        label={$t('shared_library_first_member')}
        name="shared-library-first-member"
        bind:value={firstUserId}
        options={userOptions}
        disabled={saving}
        isEdited={firstUserId !== (currentIds[0] ?? '')}
      />
      <SettingSelect
        label={$t('shared_library_second_member')}
        name="shared-library-second-member"
        bind:value={secondUserId}
        options={userOptions}
        disabled={saving}
        isEdited={secondUserId !== (currentIds[1] ?? '')}
      />

      <div class="flex justify-end gap-2">
        {#if isEnabled}
          <Button size="small" shape="round" color="danger" variant="outline" disabled={saving} onclick={handleTurnOff}>
            {$t('shared_library_turn_off')}
          </Button>
        {/if}
        <Button size="small" shape="round" disabled={saving || !isValidPair || isSamePair} onclick={handleSave}>
          {$t('save')}
        </Button>
      </div>
    </div>
  {:else}
    <div class="flex justify-center p-4"><LoadingSpinner /></div>
  {/if}
</div>
