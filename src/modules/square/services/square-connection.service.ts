import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { OrderCategory } from '../../orders/entities/order-category.entity';
import { SquareTenantApi } from '../client/square-api';
import { SquareClientFactory } from '../client/square-client.factory';
import {
    SquareConnectionHasOrdersException,
    SquareConnectionNotDisconnectedException,
    SquareReauthRequiredException,
    callSquare,
} from '../client/square-error-boundary';
import { SquareConnectionDto } from '../dto/square-connection.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareOrderLink } from '../entities/square-order-link.entity';
import { SQUARE_CONFIG_KEYS } from '../utils/square-config';

/**
 * Reads and writes `SquareConnection`s, one per business. Not a
 * `ServiceBase`: a connection is written by the OAuth flow and read on the
 * webhook path (no request context), never through generic CRUD, so every
 * method takes the connection (or its id) explicitly. Route methods take the
 * id from the path and 404 when it doesn't exist.
 */
@Injectable()
export class SquareConnectionService {
    constructor(
        @InjectRepository(SquareConnection)
        private readonly connectionRepo: Repository<SquareConnection>,
        @InjectRepository(OrderCategory)
        private readonly categoryRepo: Repository<OrderCategory>,
        private readonly clientFactory: SquareClientFactory,
        private readonly config: ConfigService,
    ) {}

    async findById(id: number): Promise<SquareConnection | null> {
        return this.connectionRepo.findOne({ where: { id } });
    }

    async findByBusiness(businessId: number): Promise<SquareConnection | null> {
        return this.connectionRepo.findOne({ where: { businessId } });
    }

    async findByMerchant(merchantId: string): Promise<SquareConnection | null> {
        return this.connectionRepo.findOne({ where: { merchantId } });
    }

    /** The connection with this id, or 404. */
    async getById(id: number): Promise<SquareConnection> {
        const connection = await this.findById(id);
        if (!connection) {
            throw new NotFoundException();
        }
        return connection;
    }

    /**
     * The business a connection belongs to, or 404. Every catalog mapping
     * target and auto-match is limited to this business.
     */
    async getBusinessId(id: number): Promise<number> {
        const connection = await this.connectionRepo.findOne({
            where: { id },
            select: { id: true, businessId: true },
        });
        if (!connection) {
            throw new NotFoundException();
        }
        return connection.businessId;
    }

    /**
     * Runs one tenant Square call through the error boundary. Every tenant
     * call goes through here, so a Square 401 marks the connection
     * `needs_reauth` before the `SquareReauthRequiredException` is rethrown.
     */
    async callTenant<T>(
        connection: SquareConnection,
        call: (api: SquareTenantApi) => Promise<T>,
    ): Promise<T> {
        try {
            return await callSquare(() =>
                call(this.clientFactory.forConnection(connection)),
            );
        } catch (err) {
            if (err instanceof SquareReauthRequiredException) {
                await this.markNeedsReauth(connection);
            }
            throw err;
        }
    }

    /**
     * Sets `needs_reauth` on `connection` and its row. Only a `connected` row
     * flips, so a concurrent disconnect isn't undone. An unsaved connection
     * (the OAuth callback's) has no row to update.
     */
    async markNeedsReauth(connection: SquareConnection): Promise<void> {
        if (connection.status !== 'connected') {
            return;
        }
        connection.status = 'needs_reauth';
        if (connection.id == null) {
            return;
        }
        await this.connectionRepo.update(
            { id: connection.id, status: 'connected' },
            { status: 'needs_reauth' },
        );
    }

    /** Every connection with its business, ordered by business name. */
    async list(): Promise<SquareConnectionDto[]> {
        const connections = await this.connectionRepo.find({
            relations: { business: true },
            order: { business: { name: 'ASC' }, id: 'ASC' },
        });
        return connections.map(toDto);
    }

    /**
     * Revokes Petsi's access with Square, then marks this connection
     * `disconnected`. Idempotent for an already-disconnected connection. Other
     * connections are untouched.
     */
    async disconnect(id: number): Promise<SquareConnectionDto> {
        const connection = await this.getById(id);
        if (connection.status !== 'disconnected') {
            await this.revoke(connection.merchantId);
            await this.markDisconnected(connection.id);
        }
        return this.getDto(connection.id);
    }

    /**
     * Hard-deletes a disconnected connection; every Square table cascades from
     * it, so the business can then connect a different merchant. 409
     * `SQUARE_CONNECTION_NOT_DISCONNECTED` unless it is `disconnected`, and 409
     * `SQUARE_CONNECTION_HAS_ORDERS` while any of its order links still has a
     * Petsi order (linked or detached). Order links whose order is gone and
     * issues for rejected orders don't block. The row is locked for the
     * checks, so a concurrent reconnect can't slip in between.
     */
    async remove(id: number): Promise<void> {
        await this.connectionRepo.manager.transaction(async (manager) => {
            const connection = await manager.findOne(SquareConnection, {
                where: { id },
                lock: { mode: 'pessimistic_write' },
            });
            if (!connection) {
                throw new NotFoundException();
            }
            if (connection.status !== 'disconnected') {
                throw new SquareConnectionNotDisconnectedException();
            }
            const hasOrders = await manager.exists(SquareOrderLink, {
                where: { connectionId: id, orderId: Not(IsNull()) },
            });
            if (hasOrders) {
                throw new SquareConnectionHasOrdersException();
            }
            await manager.delete(SquareConnection, { id });
        });
    }

    /**
     * Sets `disconnected` on one connection and wipes its stored tokens. Link
     * tables are kept, so reconnecting restores the mappings. No Square call:
     * the revocation webhook (access already revoked on Square's side) calls
     * this directly.
     */
    async markDisconnected(connectionId: number): Promise<void> {
        await this.connectionRepo.update(
            { id: connectionId },
            {
                status: 'disconnected',
                accessToken: null,
                refreshToken: null,
                accessTokenExpiresAt: null,
            },
        );
    }

    /**
     * `null` clears it. A category of another business is `REFERENCE_NOT_FOUND`,
     * like a missing one.
     */
    async setDefaultOrderCategory(
        id: number,
        orderCategoryId: number | null,
    ): Promise<SquareConnectionDto> {
        const connection = await this.getById(id);
        if (orderCategoryId != null) {
            const category = await this.categoryRepo.findOne({
                where: {
                    id: orderCategoryId,
                    businessId: connection.businessId,
                },
            });
            if (!category) {
                const errorMap = new ValidationErrorMap(connection.id);
                errorMap.addError(
                    'REFERENCE_NOT_FOUND',
                    undefined,
                    ['orderCategoryId'],
                    { value: orderCategoryId },
                );
                throw new ValidationException(errorMap);
            }
        }
        await this.connectionRepo.update(
            { id: connection.id },
            { defaultOrderCategoryId: orderCategoryId },
        );
        return this.getDto(connection.id);
    }

    private async getDto(id: number): Promise<SquareConnectionDto> {
        return toDto(
            await this.connectionRepo.findOneOrFail({
                where: { id },
                relations: { business: true },
            }),
        );
    }

    /**
     * Revokes every token the merchant granted Petsi. A 401 means access is
     * already gone, which is the outcome we want.
     */
    private async revoke(merchantId: string): Promise<void> {
        const clientId = this.config.getOrThrow<string>(
            SQUARE_CONFIG_KEYS.APPLICATION_ID,
        );
        const secret = this.config.getOrThrow<string>(
            SQUARE_CONFIG_KEYS.APPLICATION_SECRET,
        );
        try {
            await callSquare(() =>
                this.clientFactory
                    .forApp()
                    .oAuth.revokeToken(
                        { clientId, merchantId },
                        { headers: { Authorization: `Client ${secret}` } },
                    ),
            );
        } catch (err) {
            if (!(err instanceof SquareReauthRequiredException)) {
                throw err;
            }
        }
    }
}

/** `connection.business` must be loaded. */
function toDto(connection: SquareConnection): SquareConnectionDto {
    return {
        id: connection.id,
        businessId: connection.businessId,
        businessName: connection.business?.name ?? '',
        merchantName: connection.businessName,
        status: connection.status,
        defaultOrderCategoryId: connection.defaultOrderCategoryId,
    };
}
