import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { requireVersion } from '../../../common/base/service.base';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { RequestContextService } from '../../request-context/RequestContextService';
import { LocationClaim } from '../../auth/utils/jwt-payload';
import { ROLE_ADMIN, ROLE_MANAGER } from '../../roles/utils/constants';
import { ReportDefinitionDto } from '../dto/report-definition.dto';
import { ReportDefinition } from '../entities/report-definition.entity';

@Injectable()
export class ReportDefinitionService {
    constructor(
        @InjectRepository(ReportDefinition)
        private readonly repo: Repository<ReportDefinition>,
        private readonly requestContextService: RequestContextService,
    ) {}

    /** Ignores `dto.version`: a new definition starts at version 1. */
    async create(dto: ReportDefinitionDto): Promise<ReportDefinition> {
        const entity = this.repo.create({
            name: dto.name,
            visibility: dto.visibility,
            showHeader: dto.showHeader,
            params: dto.params,
            sections: dto.sections,
            version: 1,
        });
        return this.repo.save(entity);
    }

    async findAll(): Promise<ReportDefinition[]> {
        // Listing isn't location-scoped: management definitions are listed
        // for the owner or a manager/admin at any location. Running one is
        // checked against the run's scope (`ReportExecutionService`).
        const locations =
            this.requestContextService.get<LocationClaim[]>('locations') ?? [];
        const canSeeAll =
            this.requestContextService.get<boolean>('isOwner') === true ||
            locations.some(
                (l) =>
                    l.roles.includes(ROLE_MANAGER) ||
                    l.roles.includes(ROLE_ADMIN),
            );

        const qb = this.repo.createQueryBuilder('rd');
        if (!canSeeAll) {
            qb.where('rd.visibility = :vis', { vis: 'staff' });
        }
        return qb.getMany();
    }

    async findOne(id: number): Promise<ReportDefinition> {
        const entity = await this.repo.findOne({ where: { id } });
        if (!entity) {
            throw new NotFoundException(`ReportDefinition #${id} not found`);
        }
        return entity;
    }

    /**
     * Full replace. `dto.version` is required (else 400 `INVALID_REQUEST`).
     * The first statement of the transaction is the compare-and-set: it
     * increments the version where id and the sent version match, and a
     * stale version is 409 `VERSION_CONFLICT` with the row untouched. An
     * echo PUT bumps too.
     */
    async update(
        id: number,
        dto: ReportDefinitionDto,
    ): Promise<ReportDefinition> {
        const sentVersion = requireVersion(dto);
        await this.findOne(id);

        await this.repo.manager.transaction(async (manager) => {
            const result = await manager
                .createQueryBuilder()
                .update(ReportDefinition)
                .set({ version: () => '"version" + 1' })
                .where({ id, version: sentVersion })
                .execute();
            if (!result.affected) {
                throw new VersionConflictException();
            }
            await manager.update(ReportDefinition, id, {
                name: dto.name,
                visibility: dto.visibility,
                showHeader: dto.showHeader,
                params: dto.params,
                sections: dto.sections,
            });
        });
        return this.findOne(id);
    }

    async remove(id: number): Promise<void> {
        const entity = await this.findOne(id);
        await this.repo.remove(entity);
    }
}
