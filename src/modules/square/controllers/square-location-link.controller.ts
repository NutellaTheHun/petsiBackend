import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    UseGuards,
} from '@nestjs/common';
import {
    ApiBadRequestResponse,
    ApiBearerAuth,
    ApiConflictResponse,
    ApiCreatedResponse,
    ApiForbiddenResponse,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiTags,
    ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SquareLocationImportResultDto } from '../dto/square-location-import-result.dto';
import { SquareLocationLinkDto } from '../dto/square-location-link.dto';
import { UpdateSquareLocationLinkEnabledDto } from '../dto/update-square-location-link-enabled.dto';
import { CreateSquareLocationLinkLocationDto } from '../dto/create-square-location-link-location.dto';
import { UpdateSquareLocationLinkLocationDto } from '../dto/update-square-location-link-location.dto';
import { OwnerGuard } from '../../../common/guards/owner.guard';
import { SquareLocationLinkService } from '../services/square-location-link.service';

/**
 * Re-sync limit, per client IP: each run pages through the location's Square
 * orders, so it's kept well under the global limit.
 */
export const SQUARE_RESYNC_THROTTLE = { limit: 3, ttl: 60_000 };

@ApiTags('Square')
@ApiBearerAuth('access-token')
@UseGuards(OwnerGuard)
@ApiForbiddenResponse({
    description: 'Caller is not an owner',
})
@Controller('square/connections/:connectionId/location-links')
export class SquareLocationLinkController {
    constructor(private readonly linkService: SquareLocationLinkService) {}

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            "Lists a connection's Square locations and their mapping (owners)",
    })
    @ApiOkResponse({ type: [SquareLocationLinkDto] })
    @ApiNotFoundResponse({ description: 'No such connection' })
    async findAll(
        @Param('connectionId', ParseIntPipe) connectionId: number,
    ): Promise<SquareLocationLinkDto[]> {
        return this.linkService.findAll(connectionId);
    }

    @Patch(':id/location')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Maps a Square location to a Petsi location, or unmaps and disables it with null (owners)',
    })
    @ApiOkResponse({ type: SquareLocationLinkDto })
    @ApiBadRequestResponse({
        description:
            "VALIDATION_ERROR: the Petsi location does not exist in the connection's business",
    })
    @ApiNotFoundResponse({
        description: 'No such connection, or no such location link on it',
    })
    async setLocation(
        @Param('connectionId', ParseIntPipe) connectionId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: UpdateSquareLocationLinkLocationDto,
    ): Promise<SquareLocationLinkDto> {
        return this.linkService.setLocation(connectionId, id, dto.locationId);
    }

    @Post(':id/create-location')
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({
        summary:
            'Creates a Petsi location named after the Square location and maps the link to it (owners)',
    })
    @ApiCreatedResponse({ type: SquareLocationLinkDto })
    @ApiBadRequestResponse({
        description: 'VALIDATION_ERROR: the business does not exist',
    })
    @ApiNotFoundResponse({
        description: 'No such connection, or no such location link on it',
    })
    async createLocation(
        @Param('connectionId', ParseIntPipe) connectionId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: CreateSquareLocationLinkLocationDto,
    ): Promise<SquareLocationLinkDto> {
        return this.linkService.createLocation(
            connectionId,
            id,
            dto.businessId,
        );
    }

    @Patch(':id/enabled')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            "Enables or disables importing a Square location's orders; enabling runs the initial import (owners)",
    })
    @ApiOkResponse({ type: SquareLocationLinkDto })
    @ApiBadRequestResponse({
        description:
            'VALIDATION_ERROR (MISSING_PROPERTY on locationId): enabling an unmapped link',
    })
    @ApiNotFoundResponse({
        description: 'No such connection, or no such location link on it',
    })
    @ApiConflictResponse({
        description: 'SQUARE_NOT_CONNECTED / SQUARE_REAUTH_REQUIRED (enabling)',
    })
    async setEnabled(
        @Param('connectionId', ParseIntPipe) connectionId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: UpdateSquareLocationLinkEnabledDto,
    ): Promise<SquareLocationLinkDto> {
        return this.linkService.setEnabled(connectionId, id, dto.enabled);
    }

    @Post(':id/resync')
    @HttpCode(HttpStatus.OK)
    @Throttle({ default: SQUARE_RESYNC_THROTTLE })
    @ApiOperation({
        summary:
            "Re-imports an enabled Square location's upcoming orders, e.g. after an outage; safe to repeat (owners, rate-limited)",
    })
    @ApiOkResponse({ type: SquareLocationImportResultDto })
    @ApiBadRequestResponse({
        description:
            'VALIDATION_ERROR (INCONSISTENT_STATE on enabled): the link is disabled',
    })
    @ApiNotFoundResponse({
        description: 'No such connection, or no such location link on it',
    })
    @ApiConflictResponse({
        description: 'SQUARE_NOT_CONNECTED / SQUARE_REAUTH_REQUIRED',
    })
    @ApiTooManyRequestsResponse({ description: 'Re-sync rate limit reached' })
    async resync(
        @Param('connectionId', ParseIntPipe) connectionId: number,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<SquareLocationImportResultDto> {
        return this.linkService.resync(connectionId, id);
    }
}
