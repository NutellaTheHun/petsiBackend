import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { OrderCategory } from '../../orders/entities/order-category.entity';
import { SquareSellerApi } from '../client/square-api';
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
 * Reads and writes the `SquareConnection` (at most one). Not a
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

    /** Whether a `connected` connection exists. */
    async hasConnected(): Promise<boolean> {
        return this.connectionRepo.existsBy({ status: 'connected' });
    }

    /** Whether a connection (any status) to a merchant other than this one exists. */
    async hasOtherMerchant(merchantId: string): Promise<boolean> {
        return this.connectionRepo.existsBy({ merchantId: Not(merchantId) });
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
     * Runs one seller Square call through the error boundary. Every seller
     * call goes through here, so a Square 401 marks the connection
     * `needs_reauth` before the `SquareReauthRequiredException` is rethrown.
     */
    async callSeller<T>(
        connection: SquareConnection,
        call: (api: SquareSellerApi) => Promise<T>,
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

    /** The connection, as a list of zero or one. */
    async list(): Promise<SquareConnectionDto[]> {
        const connections = await this.connectionRepo.find({
            order: { id: 'ASC' },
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
     * it, so a different merchant can then be connected. 409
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

    /** `null` clears it. A missing category is `REFERENCE_NOT_FOUND`. */
    async setDefaultOrderCategory(
        id: number,
        orderCategoryId: number | null,
    ): Promise<SquareConnectionDto> {
        const connection = await this.getById(id);
        if (orderCategoryId != null) {
            const exists = await this.categoryRepo.existsBy({
                id: orderCategoryId,
            });
            if (!exists) {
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
        return toDto(await this.connectionRepo.findOneByOrFail({ id }));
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

function toDto(connection: SquareConnection): SquareConnectionDto {
    return {
        id: connection.id,
        merchantName: connection.businessName,
        status: connection.status,
        defaultOrderCategoryId: connection.defaultOrderCategoryId,
    };
}
