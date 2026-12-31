import { BadRequestException } from '@nestjs/common';
import { Expression, ExpressionBuilder, SqlBool, expressionBuilder, sql } from 'kysely';
import { AssetStatus, AssetVisibility, SystemMetadataKey } from 'src/enum.js';
import { DB } from 'src/schema/index.js';
import { anyUuid } from 'src/utils/database.js';

export const SHARED_LIBRARY_ASSET_KEY = SystemMetadataKey.SharedLibrary;

export const requireUnreservedMetadataKeys = (keys: string[]) => {
  if (keys.includes(SHARED_LIBRARY_ASSET_KEY)) {
    throw new BadRequestException(`The metadata key "${SHARED_LIBRARY_ASSET_KEY}" is reserved for the Shared Library`);
  }
};

export enum SharedLibraryFilter {
  Both = 'both',
  Personal = 'personal',
  Shared = 'shared',
}

export type SharedLibraryScope = {
  viewerId: string;
  filter?: SharedLibraryFilter;
};

type AssetExpressionBuilder = ExpressionBuilder<DB, 'asset'>;

const assetBuilder = (): AssetExpressionBuilder => expressionBuilder<DB, 'asset'>();

export const isInSharedLibrary = (eb: AssetExpressionBuilder = assetBuilder()): Expression<SqlBool> =>
  eb.exists(
    eb
      .selectFrom('asset_metadata')
      .select(sql.lit(1).as('exists'))
      .whereRef('asset_metadata.assetId', '=', 'asset.id')
      .where('asset_metadata.key', '=', SHARED_LIBRARY_ASSET_KEY),
  );

export const areSharedLibraryMembers = (
  userId: string | Expression<string>,
  otherUserId: Expression<string>,
): Expression<SqlBool> => {
  const eb = expressionBuilder<DB, never>();
  return eb.exists(
    eb
      .selectFrom('system_metadata')
      .select(sql.lit(1).as('exists'))
      .where('system_metadata.key', '=', SystemMetadataKey.SharedLibrary)
      .where(
        sql<boolean>`system_metadata.value -> 'userIds' @> jsonb_build_array(${userId}::text, ${otherUserId}::text)`,
      ),
  );
};

const isOwnerActive = (eb: AssetExpressionBuilder) =>
  eb.exists(
    eb
      .selectFrom('user as shared_library_owner')
      .select(sql.lit(1).as('exists'))
      .whereRef('shared_library_owner.id', '=', 'asset.ownerId')
      .where('shared_library_owner.deletedAt', 'is', null),
  );

export const isVisibleInSharedLibrary = (
  viewerId: string,
  eb: AssetExpressionBuilder = assetBuilder(),
): Expression<SqlBool> =>
  eb.and([
    eb('asset.visibility', '!=', AssetVisibility.Locked),
    eb('asset.status', '!=', AssetStatus.Deleted),
    isInSharedLibrary(eb),
    areSharedLibraryMembers(viewerId, eb.ref('asset.ownerId')),
    isOwnerActive(eb),
  ]);

export const isSharedWithViewer = (
  viewerId: string,
  eb: AssetExpressionBuilder = assetBuilder(),
): Expression<SqlBool> => eb.and([eb('asset.ownerId', '!=', viewerId), isVisibleInSharedLibrary(viewerId, eb)]);

export const sharedLibraryScopeFor = (userIds: string[], viewerId?: string): SharedLibraryScope | undefined =>
  viewerId && userIds.includes(viewerId) ? { viewerId } : undefined;

export const withSharedLibraryScope = (
  userIds: string[],
  scope: SharedLibraryScope | undefined,
  eb: AssetExpressionBuilder = assetBuilder(),
): Expression<SqlBool> => {
  const isOwner = eb('asset.ownerId', '=', anyUuid(userIds));
  if (!scope) {
    return isOwner;
  }

  switch (scope.filter) {
    case SharedLibraryFilter.Personal: {
      return eb.and([isOwner, eb.not(isVisibleInSharedLibrary(scope.viewerId, eb))]);
    }

    case SharedLibraryFilter.Shared: {
      return isVisibleInSharedLibrary(scope.viewerId, eb);
    }

    default: {
      return eb.or([isOwner, isSharedWithViewer(scope.viewerId, eb)]);
    }
  }
};

export const isVisibleFavorite = (viewerId: string, eb: AssetExpressionBuilder = assetBuilder()) =>
  eb.and([
    eb('asset.isFavorite', '=', true),
    eb.or([eb('asset.ownerId', '=', viewerId), isSharedWithViewer(viewerId, eb)]),
  ]);
