import {
    HttpStatus,
    Injectable,
    NotFoundException,
    OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { AppHttpException } from '../../../common/exceptions/app-http-exception';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SettingDto } from '../dto/setting.dto';
import {
    Setting,
    SettingEntity,
    SettingValueType,
} from '../entities/setting.entity';
import {
    getRegisteredValueType,
    isRegisteredSettingKey,
    SETTING_DEFAULTS,
    SETTING_KEY_REGISTRY,
    SettingKey,
} from '../utils/setting-key.registry';
import {
    deserializeSettingValue,
    SettingValue,
    serializeSettingValue,
} from '../utils/setting-value.util';
import { SettingValidator } from '../validators/setting.validator';

/**
 * One fixed set of rows, one per key in `SETTING_KEY_REGISTRY`, created at
 * bootstrap. Every role reads them, admins edit values (`PUT`), and no row is
 * created or removed through the API.
 */
@Injectable()
export class SettingsService
    extends ServiceBase<SettingEntity>
    implements OnApplicationBootstrap
{
    constructor(
        @InjectRepository(Setting) repo: Repository<Setting>,
        requestContextService: RequestContextService,
        validator: SettingValidator,
    ) {
        super(repo, 'SettingsService', requestContextService, validator);
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.ensureGlobalDefaults();
    }

    /**
     * Inserts the row (from `SETTING_DEFAULTS`) for every registered key that
     * has none. Existing rows keep their value. Idempotent and safe under
     * concurrent boots: the insert skips names the unique index already holds.
     */
    async ensureGlobalDefaults(): Promise<void> {
        const existing = await this.entityRepo.find({
            select: { id: true, name: true },
        });
        const present = new Set(existing.map((row) => row.name));
        const missing = (Object.keys(SETTING_KEY_REGISTRY) as SettingKey[])
            .filter((name) => !present.has(name))
            .map((name) => {
                const valueType = SETTING_KEY_REGISTRY[name];
                return {
                    name,
                    valueType,
                    value: serializeSettingValue(
                        valueType,
                        SETTING_DEFAULTS[name],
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

    /**
     * Rows come from `ensureGlobalDefaults`; there's no create route. Kept
     * for the base's contract: the validator only lets a registered name
     * with no row through.
     */
    protected async createEntity(
        dto: SettingDto,
        manager: EntityManager,
    ): Promise<Setting> {
        const valueType = getRegisteredValueType(dto.name)!;
        const result = manager.create(Setting, {
            name: dto.name,
            valueType,
            value: serializeSettingValue(valueType, dto.value),
        });
        return await manager.save(result);
    }

    /**
     * Applies the full DTO. `name` never changes (the validator rejects a
     * different value), and `version` is the base's.
     */
    protected updateEntity(
        dto: SettingDto,
        _manager: EntityManager,
        entity: Setting,
    ): Promise<void> {
        entity.value = serializeSettingValue(entity.valueType, dto.value);
        return Promise.resolve();
    }

    /** Every registered key keeps its row, so none can be removed. */
    async remove(id: number): Promise<boolean> {
        const row = await this.findOne(id);
        throw new AppHttpException(
            `Setting "${row.name}" is required and can't be removed`,
            HttpStatus.BAD_REQUEST,
            'SETTING_REQUIRED',
        );
    }

    /**
     * Typed accessors: the only sanctioned way for other backend code to
     * read a setting's value.
     */
    async getString(name: string): Promise<string> {
        return (await this.getTypedValue(
            name,
            SettingValueType.String,
        )) as string;
    }

    async getNumber(name: string): Promise<number> {
        return (await this.getTypedValue(
            name,
            SettingValueType.Number,
        )) as number;
    }

    async getBoolean(name: string): Promise<boolean> {
        return (await this.getTypedValue(
            name,
            SettingValueType.Boolean,
        )) as boolean;
    }

    async getJson<T = unknown>(name: string): Promise<T> {
        return (await this.getTypedValue(name, SettingValueType.Json)) as T;
    }

    private async getTypedValue(
        name: string,
        expectedType: SettingValueType,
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

        const row = await this.entityRepo.findOne({ where: { name } });
        if (!row) {
            throw new NotFoundException(`Setting "${name}" is not configured`);
        }
        return deserializeSettingValue(row.valueType, row.value);
    }
}
