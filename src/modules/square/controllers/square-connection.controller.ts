import {
    Body,
    Controller,
    Delete,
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
    ApiForbiddenResponse,
    ApiNoContentResponse,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiTags,
} from '@nestjs/swagger';
import { SquareAuthorizeUrlDto } from '../dto/square-authorize-url.dto';
import { SquareAuthorizeDto } from '../dto/square-authorize.dto';
import { SquareConnectionDto } from '../dto/square-connection.dto';
import { UpdateSquareDefaultCategoryDto } from '../dto/update-square-default-category.dto';
import { OwnerGuard } from '../../../common/guards/owner.guard';
import { SquareConnectionService } from '../services/square-connection.service';
import { SquareOAuthService } from '../services/square-oauth.service';

@ApiTags('Square')
@ApiBearerAuth('access-token')
@UseGuards(OwnerGuard)
@ApiForbiddenResponse({
    description: 'Caller is not an owner',
})
@Controller('square/connections')
export class SquareConnectionController {
    constructor(
        private readonly connectionService: SquareConnectionService,
        private readonly oauthService: SquareOAuthService,
    ) {}

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Lists the Square connections, one per business at most (owners)',
    })
    @ApiOkResponse({ type: SquareConnectionDto, isArray: true })
    async list(): Promise<SquareConnectionDto[]> {
        return this.connectionService.list();
    }

    @Post('authorize')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Starts connecting a Square account to a business: returns the Square authorize URL to navigate to (owners)',
    })
    @ApiOkResponse({ type: SquareAuthorizeUrlDto })
    @ApiBadRequestResponse({
        description: 'VALIDATION_ERROR: the business does not exist',
    })
    async authorize(
        @Body() dto: SquareAuthorizeDto,
    ): Promise<SquareAuthorizeUrlDto> {
        return this.oauthService.start(dto.businessId);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Disconnects one Square connection: revokes access and keeps all its mappings for a later reconnect (owners)',
    })
    @ApiOkResponse({ type: SquareConnectionDto })
    @ApiNotFoundResponse({ description: 'No connection with this id' })
    async disconnect(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<SquareConnectionDto> {
        return this.connectionService.disconnect(id);
    }

    @Post(':id/remove')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({
        summary:
            'Removes a disconnected Square connection and all its mappings, so the business can connect a different Square account (owners)',
    })
    @ApiNoContentResponse({ description: 'Connection removed' })
    @ApiConflictResponse({
        description:
            'SQUARE_CONNECTION_NOT_DISCONNECTED: disconnect first; SQUARE_CONNECTION_HAS_ORDERS: an imported order still exists',
    })
    @ApiNotFoundResponse({ description: 'No connection with this id' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        await this.connectionService.remove(id);
    }

    @Patch(':id/default-category')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            "Sets or clears the order category stamped on this connection's imported orders (owners)",
    })
    @ApiOkResponse({ type: SquareConnectionDto })
    @ApiBadRequestResponse({
        description: 'VALIDATION_ERROR: the category does not exist',
    })
    @ApiNotFoundResponse({ description: 'No connection with this id' })
    async setDefaultCategory(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: UpdateSquareDefaultCategoryDto,
    ): Promise<SquareConnectionDto> {
        return this.connectionService.setDefaultOrderCategory(
            id,
            dto.orderCategoryId,
        );
    }
}
