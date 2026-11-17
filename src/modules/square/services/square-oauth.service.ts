import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { Business } from '../../businesses/entities/business.entity';
import { OrderCategory } from '../../orders/entities/order-category.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SquareClientFactory } from '../client/square-client.factory';
import {
    SquareUpstreamException,
    callSquare,
} from '../client/square-error-boundary';
import { SquareAuthorizeUrlDto } from '../dto/square-authorize-url.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import {
    SQUARE_CONFIG_KEYS,
    SQUARE_OAUTH_SCOPES,
    buildSquareAuthorizeUrl,
} from '../utils/square-config';
import { SquareConnectionService } from './square-connection.service';
import { SquareOAuthStateService } from './square-oauth-state.service';
import { SquarePostConnectService } from './square-post-connect.service';
import { SquareTokenCryptoService } from './square-token-crypto.service';

/** The default order category pre-selected on connect, matched case-insensitively. */
export const SQUARE_DEFAULT_CATEGORY_NAME = 'Square';

/**
 * What the callback tells the frontend, as `?square=<outcome>` on the
 * settings URL. Only `connected` stores anything.
 * - `merchant_in_use`: this Square account is connected to another business.
 * - `business_has_other_merchant`: the business already has a connection
 *   (any status) to a different Square account; remove it first.
 */
export const SQUARE_OAUTH_OUTCOMES = [
    'connected',
    'declined',
    'invalid_state',
    'merchant_in_use',
    'business_has_other_merchant',
    'invalid_request',
] as const;

export type SquareOAuthOutcome = (typeof SQUARE_OAUTH_OUTCOMES)[number];

export interface SquareOAuthCallbackQuery {
    code?: string;
    state?: string;
    error?: string;
}

/** Square's OAuth code flow: start (authorize URL) and callback (token exchange). */
@Injectable()
export class SquareOAuthService {
    constructor(
        @InjectRepository(SquareConnection)
        private readonly connectionRepo: Repository<SquareConnection>,
        @InjectRepository(OrderCategory)
        private readonly categoryRepo: Repository<OrderCategory>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        private readonly connectionService: SquareConnectionService,
        private readonly stateService: SquareOAuthStateService,
        private readonly postConnect: SquarePostConnectService,
        private readonly clientFactory: SquareClientFactory,
        private readonly tokenCrypto: SquareTokenCryptoService,
        private readonly requestContextService: RequestContextService,
        private readonly config: ConfigService,
    ) {}

    /**
     * The authorize URL for connecting `businessId`, with a fresh single-use
     * state. The business must exist (`REFERENCE_NOT_FOUND` on `businessId`).
     */
    async start(businessId: number): Promise<SquareAuthorizeUrlDto> {
        if (!(await this.businessRepo.existsBy({ id: businessId }))) {
            const errorMap = new ValidationErrorMap();
            errorMap.addError(
                'REFERENCE_NOT_FOUND',
                undefined,
                ['businessId'],
                {
                    value: businessId,
                },
            );
            throw new ValidationException(errorMap);
        }
        // Interim: the connection still stores the tenant for the link tables
        const tenantId = this.requestContextService.get<number>('tenantId');
        if (tenantId == null) {
            throw new NotFoundException();
        }
        const userId = this.requestContextService.get<number>('userId') ?? null;
        const state = await this.stateService.issue({
            businessId,
            tenantId,
            userId,
        });
        return {
            authorizeUrl: buildSquareAuthorizeUrl(
                this.config.get<string>('NODE_ENV'),
                this.config.getOrThrow<string>(
                    SQUARE_CONFIG_KEYS.APPLICATION_ID,
                ),
                state,
            ),
        };
    }

    /**
     * Handles Square's redirect. The business comes only from the verified
     * state. Resolution, in order:
     * 1. the merchant is connected to another business → `merchant_in_use`;
     * 2. the business has a connection to a different merchant →
     *    `business_has_other_merchant`;
     * 3. the business's connection to this merchant → refresh tokens and
     *    status, keeping all links;
     * 4. otherwise create the connection.
     * Nothing is written or revoked for 1 and 2. Runs the post-connect syncs;
     * never imports orders. Square failures propagate (the global filter logs
     * them).
     */
    async handleCallback(
        query: SquareOAuthCallbackQuery,
    ): Promise<SquareOAuthOutcome> {
        if (query.error) {
            if (query.state) {
                // Burn the nonce so the state can't be reused
                await this.stateService.consume(query.state);
            }
            return 'declined';
        }
        if (!query.state) {
            return 'invalid_state';
        }
        const verified = await this.stateService.consume(query.state);
        if (!verified) {
            return 'invalid_state';
        }
        if (!query.code) {
            return 'invalid_request';
        }
        const { businessId, tenantId } = verified;

        const token = await callSquare(() =>
            this.clientFactory.forApp().oAuth.obtainToken({
                clientId: this.config.getOrThrow<string>(
                    SQUARE_CONFIG_KEYS.APPLICATION_ID,
                ),
                clientSecret: this.config.getOrThrow<string>(
                    SQUARE_CONFIG_KEYS.APPLICATION_SECRET,
                ),
                code: query.code,
                redirectUri: this.config.getOrThrow<string>(
                    SQUARE_CONFIG_KEYS.OAUTH_REDIRECT_URL,
                ),
                grantType: 'authorization_code',
            }),
        );
        if (!token.accessToken || !token.refreshToken || !token.merchantId) {
            throw new SquareUpstreamException('incomplete token response');
        }

        const merchantOwner = await this.connectionService.findByMerchant(
            token.merchantId,
        );
        if (merchantOwner && merchantOwner.businessId !== businessId) {
            // Don't revoke: that would cut off the other business's access too
            return 'merchant_in_use';
        }
        const existing =
            await this.connectionService.findByBusiness(businessId);
        if (existing && existing.merchantId !== token.merchantId) {
            // merchantId never changes on a row: the old account's links stay
            // with it until the owner removes the connection
            return 'business_has_other_merchant';
        }

        const connection =
            existing ??
            this.connectionRepo.create({
                businessId,
                tenantId,
                merchantId: token.merchantId,
            });
        connection.accessToken = this.tokenCrypto.encrypt(token.accessToken);
        connection.refreshToken = this.tokenCrypto.encrypt(token.refreshToken);
        connection.accessTokenExpiresAt = token.expiresAt
            ? new Date(token.expiresAt)
            : null;
        connection.scopes = [...SQUARE_OAUTH_SCOPES];
        connection.status = 'connected';
        if (connection.defaultOrderCategoryId == null) {
            connection.defaultOrderCategoryId =
                await this.findDefaultCategoryId();
        }

        const { merchant } = await this.connectionService.callTenant(
            connection,
            (api) => api.merchants.get({ merchantId: 'me' }),
        );
        connection.businessName = merchant?.businessName ?? null;

        const saved = await this.connectionRepo.save(connection);
        await this.postConnect.run(saved);
        return 'connected';
    }

    /** The settings URL with the outcome appended, for the browser redirect. */
    settingsRedirectUrl(outcome: SquareOAuthOutcome): string {
        const url = new URL(
            this.config.getOrThrow<string>(SQUARE_CONFIG_KEYS.SETTINGS_URL),
        );
        url.searchParams.set('square', outcome);
        return url.toString();
    }

    /**
     * The "Square" order category, if exactly one matches. Never creates one.
     * Until catalog mapping is scoped by business this matches across every
     * business, so one "Square" category per business is ambiguous (null).
     */
    private async findDefaultCategoryId(): Promise<number | null> {
        const matches = await this.categoryRepo
            .createQueryBuilder('category')
            .where('LOWER(category.name) = LOWER(:name)', {
                name: SQUARE_DEFAULT_CATEGORY_NAME,
            })
            .getMany();
        return matches.length === 1 ? matches[0].id : null;
    }
}
