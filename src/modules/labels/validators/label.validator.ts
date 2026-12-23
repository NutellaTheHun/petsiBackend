import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { LabelDto } from '../dto/label/label.dto';
import { LabelType } from '../entities/label-type.entity';
import { Label, LabelEntity } from '../entities/label.entity';

/**
 * Validates the full `LabelDto` against the stored label (`ctx.stored`,
 * loaded with its menu item and label type by `ServiceBase.update`; none on
 * create).
 *
 * The menu item and the label type must exist (`REFERENCE_NOT_FOUND`); label
 * types are global. One label per menu item and label type
 * (`ALREADY_EXISTS` on `labelType`).
 */
@Injectable()
export class LabelValidator extends ValidatorBase<LabelEntity> {
    constructor(
        @InjectRepository(Label)
        private readonly repo: Repository<Label>,

        @InjectRepository(LabelType)
        private readonly labelTypeRepo: Repository<LabelType>,

        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Label', requestContextService);
    }

    protected async validateRequest(
        dto: LabelDto,
        ctx: ValidatorContext<Label>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceExists(
            dto.menuItemId,
            this.menuItemRepo,
            'menuItem',
            errorMap,
        );
        await this.helper.enforceExists(
            dto.labelTypeId,
            this.labelTypeRepo,
            'labelType',
            errorMap,
        );

        const exists = await this.repo.findOne({
            where: {
                menuItem: { id: dto.menuItemId },
                labelType: { id: dto.labelTypeId },
            },
        });
        if (exists && exists.id !== stored?.id) {
            errorMap.addError('ALREADY_EXISTS', undefined, ['labelType']);
        }

        return errorMap;
    }
}
