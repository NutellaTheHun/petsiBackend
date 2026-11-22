import { Injectable } from '@nestjs/common';
import { BuilderBase } from '../../../common/base/builder.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateTemplateDto } from '../dto/template/create-template.dto';
import { UpdateTemplateDto } from '../dto/template/update-template.dto';
import { Template } from '../entities/template.entity';

/**
 * Seed-time builder. Template items are seeded with `TemplateMenuItemBuilder`
 * (the service writes them from `templateMenuItems` rows).
 */
@Injectable()
export class TemplateBuilder extends BuilderBase<Template> {
    constructor(requestContextService: RequestContextService) {
        super(Template, 'TemplateBuilder', requestContextService);
    }

    protected createEntity(dto: CreateTemplateDto): void {
        if (dto.name !== undefined) {
            this.name(dto.name);
        }
    }

    protected updateEntity(dto: UpdateTemplateDto): void {
        if (dto.name !== undefined) {
            this.name(dto.name);
        }
    }

    public name(name: string): this {
        return this.setPropByVal('name', name);
    }
}
