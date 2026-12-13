import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import {
  SharedLibraryAdminResponseDto,
  SharedLibraryAdminUpdateDto,
  SharedLibraryResponseDto,
} from 'src/dtos/shared-library.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { SharedLibraryService } from 'src/services/shared-library.service.js';

@ApiTags(ApiTag.SharedLibrary)
@Controller('shared-library')
export class SharedLibraryController {
  constructor(private service: SharedLibraryService) {}

  @Get()
  @Authenticated({ permission: Permission.AssetRead })
  @Endpoint({
    summary: 'Retrieve the Shared Library',
    description: 'Retrieve whether the current user is a member of the Shared Library and who the other member is.',
    history: new HistoryBuilder().added('v3.4.2'),
  })
  getSharedLibrary(@Auth() auth: AuthDto): Promise<SharedLibraryResponseDto> {
    return this.service.get(auth);
  }

  @Put('assets')
  @Authenticated({ permission: Permission.AssetUpdate })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Add assets to the Shared Library',
    description:
      'Add assets owned by the current user to the Shared Library. Live photo videos and stacked assets are added with them.',
    history: new HistoryBuilder().added('v3.4.2'),
  })
  addSharedLibraryAssets(@Auth() auth: AuthDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.shareAssets(auth, dto);
  }

  @Delete('assets')
  @Authenticated({ permission: Permission.AssetUpdate })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Remove assets from the Shared Library',
    description:
      "Move assets owned by the current user back to their personal library. They are also removed from the other member's albums.",
    history: new HistoryBuilder().added('v3.4.2'),
  })
  removeSharedLibraryAssets(@Auth() auth: AuthDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.unshareAssets(auth, dto);
  }
}

@ApiTags(ApiTag.SharedLibrary)
@Controller('admin/shared-library')
export class SharedLibraryAdminController {
  constructor(private service: SharedLibraryService) {}

  @Get()
  @Authenticated({ permission: Permission.SystemConfigRead, admin: true })
  @Endpoint({
    summary: 'Retrieve the Shared Library configuration',
    description: 'Retrieve the members of the Shared Library and how many assets and album entries it contains.',
    history: new HistoryBuilder().added('v3.4.2'),
  })
  getSharedLibraryConfig(): Promise<SharedLibraryAdminResponseDto> {
    return this.service.getAdmin();
  }

  @Put()
  @Authenticated({ permission: Permission.SystemConfigUpdate, admin: true })
  @Endpoint({
    summary: 'Update the Shared Library configuration',
    description:
      "Set the two members of the Shared Library, or turn it off with an empty list. Turning it off or changing the members removes each member's photos from the other member's albums. Choosing a different pair clears all shared assets.",
    history: new HistoryBuilder().added('v3.4.2'),
  })
  updateSharedLibraryConfig(@Body() dto: SharedLibraryAdminUpdateDto): Promise<SharedLibraryAdminResponseDto> {
    return this.service.updateAdmin(dto);
  }
}
