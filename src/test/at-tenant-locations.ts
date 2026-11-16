import { FindOperator, Raw } from 'typeorm';

/**
 * Interim, for specs that still seed per tenant: location-scoped rows
 * (orders and their lines) carry no tenant, so match a `locationId` at any
 * of the tenant's locations instead. Use as
 * `orderRepo.delete({ locationId: atTenantLocations(tenant.id) })`.
 * Removed with tenancy.
 */
export function atTenantLocations(tenantId: number): FindOperator<number> {
    // TypeORM types every Raw() as FindOperator<any>.
    return Raw(
        (column) =>
            `${column} IN (SELECT "id" FROM "location" WHERE "tenantId" = :atTenantId)`,
        { atTenantId: tenantId },
    ) as FindOperator<number>;
}
