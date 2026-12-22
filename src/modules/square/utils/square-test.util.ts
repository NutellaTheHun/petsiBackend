import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import { Business } from '../../businesses/entities/business.entity';
import { Order } from '../../orders/entities/order.entity';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareOrderLink } from '../entities/square-order-link.entity';
import { SquareTokenCryptoService } from '../services/square-token-crypto.service';
import { SQUARE_OAUTH_SCOPES } from './square-config';

/**
 * Shared spec seed helper, next to `seedBusiness` and `seedLocation`: saves a
 * `connected` Square connection for `business` and returns it. Merchant id
 * `${P}-merchant-${business.id}`, encrypted tokens `${P}-access-token` /
 * `${P}-refresh-token`. A business has at most one connection, so a second
 * connection needs a second business. It registers no cleanup. Spec cleanup
 * order: the spec's orders, then the connection (every Square table cascades
 * from it), then locations, then the business (its FK restricts deletes).
 */
export async function seedSquareConnection(
    repo: Repository<SquareConnection>,
    tokenCrypto: SquareTokenCryptoService,
    P: string,
    business: Pick<Business, 'id'>,
    overrides: Partial<SquareConnection> = {},
): Promise<SquareConnection> {
    return repo.save(
        repo.create({
            businessId: business.id,
            merchantId: `${P}-merchant-${business.id}`,
            businessName: `${P}-business`,
            accessToken: tokenCrypto.encrypt(`${P}-access-token`),
            refreshToken: tokenCrypto.encrypt(`${P}-refresh-token`),
            accessTokenExpiresAt: new Date(Date.now() + 30 * 86_400_000),
            scopes: [...SQUARE_OAUTH_SCOPES],
            status: 'connected',
            ...overrides,
        }),
    );
}

/**
 * Deletes every order the connections' order links point at (imported,
 * retried or seeded with a link; linked or detached). Orders carry no
 * location or connection, so this is how a Square spec finds its orders.
 * Run it before the order links go (a deleted connection cascades them).
 */
export async function deleteConnectionOrders(
    manager: EntityManager,
    connectionIds: number | number[],
): Promise<void> {
    const links = await manager.find(SquareOrderLink, {
        where: {
            connectionId: In([connectionIds].flat()),
            orderId: Not(IsNull()),
        },
        select: { id: true, orderId: true },
    });
    const orderIds = links.map((link) => link.orderId!);
    if (orderIds.length) {
        await manager.delete(Order, orderIds);
    }
}

/** Injectable wrapper so specs don't need the repo and crypto service. */
@Injectable()
export class SquareTestUtil {
    constructor(
        @InjectRepository(SquareConnection)
        private readonly connectionRepo: Repository<SquareConnection>,
        private readonly tokenCrypto: SquareTokenCryptoService,
    ) {}

    /** {@link seedSquareConnection} with the module's repo and crypto service. */
    async seedConnection(
        P: string,
        business: Pick<Business, 'id'>,
        overrides: Partial<SquareConnection> = {},
    ): Promise<SquareConnection> {
        return seedSquareConnection(
            this.connectionRepo,
            this.tokenCrypto,
            P,
            business,
            overrides,
        );
    }
}
