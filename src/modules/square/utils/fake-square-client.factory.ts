import { Injectable } from '@nestjs/common';
import { SquareAppApi, SquareSellerApi } from '../client/square-api';
import { SquareClientFactory } from '../client/square-client.factory';

function notStubbed(method: string): () => Promise<never> {
    return () =>
        Promise.reject(
            new Error(`FakeSquareClientFactory: ${method} is not stubbed`),
        );
}

/** A seller API whose every method rejects until a spec assigns a fixture. */
export function unstubbedSellerApi(): SquareSellerApi {
    return {
        orders: {
            get: notStubbed('orders.get'),
            batchGet: notStubbed('orders.batchGet'),
            search: notStubbed('orders.search'),
        },
        catalog: {
            search: notStubbed('catalog.search'),
            batchGet: notStubbed('catalog.batchGet'),
            object: { get: notStubbed('catalog.object.get') },
        },
        locations: {
            list: notStubbed('locations.list'),
            get: notStubbed('locations.get'),
        },
        merchants: { get: notStubbed('merchants.get') },
    };
}

export function unstubbedAppApi(): SquareAppApi {
    return {
        oAuth: {
            obtainToken: notStubbed('oAuth.obtainToken'),
            revokeToken: notStubbed('oAuth.revokeToken'),
        },
    };
}

/**
 * Test double for `SquareClientFactory`. The connection-status check and token
 * decryption are inherited; only client construction is replaced. Specs assign
 * typed `Square.*` fixtures to `sellerApi` / `appApi` methods, and can read the
 * decrypted tokens the factory was asked to use.
 */
@Injectable()
export class FakeSquareClientFactory extends SquareClientFactory {
    sellerApi: SquareSellerApi = unstubbedSellerApi();
    appApi: SquareAppApi = unstubbedAppApi();
    readonly sellerAccessTokens: string[] = [];

    reset(): void {
        this.sellerApi = unstubbedSellerApi();
        this.appApi = unstubbedAppApi();
        this.sellerAccessTokens.length = 0;
    }

    protected createSellerClient(accessToken: string): SquareSellerApi {
        this.sellerAccessTokens.push(accessToken);
        return this.sellerApi;
    }

    protected createAppClient(): SquareAppApi {
        return this.appApi;
    }
}
