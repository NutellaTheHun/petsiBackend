import {
    ForbiddenException,
    HttpStatus,
    Injectable,
    NotFoundException,
    OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Repository } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { AppHttpException } from '../../../common/exceptions/app-http-exception';
import { Location } from '../../locations/entities/location.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateSettingDto } from '../dto/create-setting.dto';
import { EffectiveSettingDto } from '../dto/effective-setting.dto';
import { UpdateSettingDto } from '../dto/update-setting.dto';
import {
    Setting,
    SettingEntity,
    SettingValueType,
} from '../entities/setting.entity';
import {
    getRegisteredValueType,
    isRegisteredSettingKey,
    SETTING_GLOBAL_DEFAULTS,
    SETTING_KEY_REGISTRY,
    SettingKey,
} from '../utils/setting-key.registry';
import {
    deserializeSettingValue,
    SettingValue,
    serializeSettingValue,
} from '../utils/setting-value.util';
import { SettingChangeDetector } from '../utils/change-detectors/setting.change-detector';
import { SettingValidator } from '../validators/setting.validator';

/**
 * Global defaults (`businessId: null`) plus per-business overrides. Rows
 * aren't scoped to the caller: raw reads are open to `@Roles` holders and
 * writes are owner-only (`OwnerGuard` on the controller). Effective values
 * for a location resolve location → business → that business's override,
 * falling back to the global default.
 */
@Injectable()
export class SettingsService
    extends ServiceBase<SettingEntity>
    implements OnApplicationBootstrap
{
    constructor(
        @InjectRepository(Setting) repo: Repository<Setting>,
        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,
        requestContextService: RequestContextService,
        validator: SettingValidator,
        private readonly settingChangeDetector: SettingChangeDetector,
    ) {
        super(repo, 'SettingsService', requestContextService, validator);
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.ensureGlobalDefaults();
    }

    /**
     * Inserts the global default row (from `SETTING_GLOBAL_DEFAULTS`) for
     * every registered key that has none. Existing rows keep their value.
     * Idempotent and safe under concurrent boots: the insert skips rows the
     * partial unique index already holds.
     */
    async ensureGlobalDefaults(): Promise<void> {
        const existing = await this.entityRepo.find({
            where: { businessId: IsNull() },
        });
        const present = new Set(existing.map((row) => row.name));
        const missing = (Object.keys(SETTING_KEY_REGISTRY) as SettingKey[])
            .filter((name) => !present.has(name))
            .map((name) => {
                const valueType = SETTING_KEY_REGISTRY[name];
                return {
                    businessId: null,
                    name,
                    valueType,
                    value: serializeSettingValue(
                        valueType,
                        SETTING_GLOBAL_DEFAULTS[name],
                    ),
                };
            });
        if (missing.length === 0) {
            return;
        }
        await this.entityRepo
            .createQueryBuilder()
            .insert()
            .into(Setting)
            .values(missing)
            .orIgnore()
            .execute();
    }

    protected async createEntity(
        dto: CreateSettingDto,
        manager: EntityManager,
    ): Promise<Setting> {
        const valueType = getRegisteredValueType(dto.name)!;
        const result = manager.create(Setting, {
            businessId: dto.businessId ?? null,
            name: dto.name,
            valueType,
            value: serializeSettingValue(valueType, dto.value),
        });
        return await manager.save(result);
    }

    protected async updateEntity(
        dto: UpdateSettingDto,
        manager: EntityManager,
        entity: Setting,
    ): Promise<void> {
        if (dto.value !== undefined) {
            entity.value = serializeSettingValue(entity.valueType, dto.value);
        }
        await manager.save(entity);
    }

    protected getChangeDetector() {
        return this.settingChangeDetector;
    }

    /**
     * A global default can't be removed: every registered key keeps one, so
     * resolution always has a fallback. Business overrides can be removed,
     * after which that business falls back to the global default.
     */
    async remove(id: number): Promise<boolean> {
        const row = await this.findOne(id);
        if (row.businessId == null) {
            throw new AppHttpException(
                `Setting "${row.name}" is a global default and can't be removed`,
                HttpStatus.BAD_REQUEST,
                'SETTING_GLOBAL_DEFAULT_REQUIRED',
            );
        }
        return super.remove(id);
    }

    /**
     * Typed accessors — the only sanctioned way for other backend code to
     * read a setting's value. They resolve the effective value (the
     * business override for the location's business, falling back to the
     * global default) for whatever `locationId` the caller supplies, or the
     * global default without one. They are trusted internal calls: unlike
     * `getEffectiveSettings`, they do not check the *current request's*
     * location authorization, since callers may resolve settings for a
     * location that isn't the acting user's own (e.g. an order's location
     * during background processing).
     */
    async getString(name: string, locationId?: number): Promise<string> {
        return (await this.getTypedValue(
            name,
            SettingValueType.String,
            locationId,
        )) as string;
    }

    async getNumber(name: string, locationId?: number): Promise<number> {
        return (await this.getTypedValue(
            name,
            SettingValueType.Number,
            locationId,
        )) as number;
    }

    async getBoolean(name: string, locationId?: number): Promise<boolean> {
        return (await this.getTypedValue(
            name,
            SettingValueType.Boolean,
            locationId,
        )) as boolean;
    }

    async getJson<T = unknown>(name: string, locationId?: number): Promise<T> {
        return (await this.getTypedValue(
            name,
            SettingValueType.Json,
            locationId,
        )) as T;
    }

    /**
     * Full effective settings list (global defaults, with the location's
     * business overrides applied on top) for one HTTP call — powers the
     * frontend "current settings" fetch and the owner audit view. Unlike
     * the typed accessors, this checks the *caller's* authorization: a
     * non-owner may only request a location they're assigned to. Without a
     * `locationId` it returns the global defaults (only the owner gets past
     * the route's `@LocationScope` with none).
     */
    async getEffectiveSettings(
        locationId?: number,
    ): Promise<EffectiveSettingDto[]> {
        if (locationId != null) {
            this.assertLocationAuthorized(locationId);
        }

        const defaults = await this.entityRepo.find({
            where: { businessId: IsNull() },
        });
        const businessId =
            locationId != null
                ? await this.getLocationBusinessId(locationId)
                : null;
        const overrides =
            businessId != null
                ? await this.entityRepo.find({ where: { businessId } })
                : [];

        const overrideByName = new Map(overrides.map((o) => [o.name, o]));

        const merged: EffectiveSettingDto[] = defaults.map((def) => {
            const override = overrideByName.get(def.name);
            const source = override ?? def;
            return {
                name: source.name,
                valueType: source.valueType,
                value: deserializeSettingValue(source.valueType, source.value),
                isOverridden: !!override,
            };
        });

        for (const override of overrides) {
            if (!defaults.some((def) => def.name === override.name)) {
                merged.push({
                    name: override.name,
                    valueType: override.valueType,
                    value: deserializeSettingValue(
                        override.valueType,
                        override.value,
                    ),
                    isOverridden: true,
                });
            }
        }

        return merged;
    }

    /**
     * The owner (`isOwner` in the request context) reaches every location;
     * anyone else only the locations in their `locations` assignments.
     */
    private assertLocationAuthorized(locationId: number): void {
        if (this.requestContextService.get<boolean>('isOwner') === true) {
            return;
        }
        const locations =
            this.requestContextService.get<
                { locationId: number; roles: string[] }[]
            >('locations') ?? [];
        if (!locations.some((l) => l.locationId === locationId)) {
            throw new ForbiddenException();
        }
    }

    private async getLocationBusinessId(locationId: number): Promise<number> {
        const location = await this.locationRepo.findOne({
            where: { id: locationId },
            select: { id: true, businessId: true },
        });
        if (!location) {
            throw new NotFoundException(`Location ${locationId} not found`);
        }
        return location.businessId;
    }

    private async getTypedValue(
        name: string,
        expectedType: SettingValueType,
        locationId?: number,
    ): Promise<SettingValue> {
        if (!isRegisteredSettingKey(name)) {
            throw new AppHttpException(
                `Unregistered setting key: ${name}`,
                HttpStatus.BAD_REQUEST,
                'UNREGISTERED_SETTING_KEY',
            );
        }

        const registeredType = getRegisteredValueType(name);
        if (registeredType !== expectedType) {
            throw new AppHttpException(
                `Setting "${name}" is registered as ${registeredType}, not ${expectedType}`,
                HttpStatus.INTERNAL_SERVER_ERROR,
                'SETTING_TYPE_MISMATCH',
            );
        }

        const row = await this.resolveEffectiveRow(name, locationId);
        if (!row) {
            throw new NotFoundException(`Setting "${name}" is not configured`);
        }
        return deserializeSettingValue(row.valueType, row.value);
    }

    private async resolveEffectiveRow(
        name: string,
        locationId?: number,
    ): Promise<Setting | null> {
        if (locationId != null) {
            const businessId = await this.getLocationBusinessId(locationId);
            const override = await this.entityRepo.findOne({
                where: { businessId, name },
            });
            if (override) {
                return override;
            }
        }

        return this.entityRepo.findOne({
            where: { businessId: IsNull(), name },
        });
    }
}
