import { createZodDto } from '@immich/nestjs-standard-schema/zod';
import z from 'zod';
import { UserResponseSchema } from 'src/dtos/user.dto.js';
import { SharedLibraryFilter } from 'src/utils/shared-library.js';

export const SharedLibraryFilterSchema = z
  .enum(SharedLibraryFilter)
  .describe('Which library to show: both, only the personal library, or only the Shared Library')
  .meta({ id: 'SharedLibraryFilter' });

const SharedLibraryResponseSchema = z
  .object({
    isEnabled: z.boolean().describe('Whether the current user is a member of an active Shared Library'),
    partner: UserResponseSchema.optional().describe('The other member of the Shared Library'),
  })
  .describe('Shared Library of the current user')
  .meta({ id: 'SharedLibraryResponseDto' });

const SharedLibraryAdminResponseSchema = z
  .object({
    users: z.array(UserResponseSchema).describe('Members of the Shared Library'),
    sharedAssetCount: z.int().min(0).describe('Number of assets in the Shared Library'),
    albumEntryCount: z.int().min(0).describe("Number of album entries that contain the other member's shared assets"),
  })
  .describe('Shared Library configuration')
  .meta({ id: 'SharedLibraryAdminResponseDto' });

const SharedLibraryAdminUpdateSchema = z
  .object({
    userIds: z
      .array(z.uuidv4())
      .refine((ids) => ids.length === 0 || (ids.length === 2 && ids[0] !== ids[1]), {
        message: 'Provide either no users or two different users',
      })
      .describe('Members of the Shared Library; an empty list turns it off'),
  })
  .meta({ id: 'SharedLibraryAdminUpdateDto' });

export class SharedLibraryResponseDto extends createZodDto(SharedLibraryResponseSchema) {}
export class SharedLibraryAdminResponseDto extends createZodDto(SharedLibraryAdminResponseSchema) {}
export class SharedLibraryAdminUpdateDto extends createZodDto(SharedLibraryAdminUpdateSchema) {}
