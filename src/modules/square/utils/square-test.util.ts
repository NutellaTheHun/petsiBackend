import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Business } from '../../businesses/entities/business.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareTokenCryptoService } from '../services/square-token-crypto.service';
import { SQUARE_OAUTH_SCOPES } from './square-config';

/**
 * Shared spec seed helper, next to `seedBusiness` and `seedLocation`: saves a
 * `connected` Square connection for `business` and returns it. Merchant id
 * `${P}-merchant-${business.id}`, encrypted tokens `${P}-access-token` /
 * `${P}-refresh-token`. A business has at most one connection, so a second
 * connection needs a second business. It registers no cleanup; the caller
 * deletes the connection before the business (the business FK restricts
 * deletes). Takes the tenant too until the Square tables key by connection.
 */
export async function seedSquareConnection(
    repo: Repository<SquareConnection>,
    tokenCrypto: SquareTokenCryptoService,
    P: string,
    business: Pick<Business, 'id'>,
    tenant: Pick<Tenant, 'id'>,
    overrides: Partial<SquareConnection> = {},
): Promise<SquareConnection> {
    return repo.save(
        repo.create({
            businessId: business.id,
            tenantId: tenant.id,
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
        tenant: Pick<Tenant, 'id'>,
        overrides: Partial<SquareConnection> = {},
    ): Promise<SquareConnection> {
        return seedSquareConnection(
            this.connectionRepo,
            this.tokenCrypto,
            P,
            business,
            tenant,
            overrides,
        );
    }
}
