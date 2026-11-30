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
 * A label has no business of its own; it takes its menu item's business,
 * and its label type must be in that business. The label type is checked
 * against the menu item's business and reported on `labelType`, except on an
 * update that changes only the menu item (the label type is echoed): then
 * the menu item is checked against the stored label type's business and
 * reported on `menuItem`. Another business's row is `REFERENCE_NOT_FOUND`,
 * like a missing one. One label per menu item and label type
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

        const onlyMenuItemChanges =
            stored !== undefined &&
            dto.labelTypeId === stored.labelType?.id &&
            dto.menuItemId !== stored.menuItem?.id;

        if (onlyMenuItemChanges) {
            // The menu item must be in the stored label type's business.
            await this.helper.enforceSameBusiness(
                stored.labelType.businessId,
                [
                    {
                        field: 'menuItem',
                        repo: this.menuItemRepo,
                        id: dto.menuItemId,
                    },
                ],
                errorMap,
            );
        } else {
            await this.helper.enforceExists(
                dto.menuItemId,
                this.menuItemRepo,
                'menuItem',
                errorMap,
            );
            const menuItemBusinessId = await this.findMenuItemBusinessId(
                dto.menuItemId,
            );
            if (menuItemBusinessId != null) {
                await this.helper.enforceSameBusiness(
                    menuItemBusinessId,
                    [
                        {
                            field: 'labelType',
                            repo: this.labelTypeRepo,
                            id: dto.labelTypeId,
                        },
                    ],
                    errorMap,
                );
            } else {
                await this.helper.enforceExists(
                    dto.labelTypeId,
                    this.labelTypeRepo,
                    'labelType',
                    errorMap,
                );
            }
        }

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

    /** The business of a menu item, or undefined when the id is unknown. */
    private async findMenuItemBusinessId(
        menuItemId: number,
    ): Promise<number | undefined> {
        const item = await this.menuItemRepo.findOne({
            where: { id: menuItemId },
            select: { id: true, businessId: true },
            loadEagerRelations: false,
        });
        return item?.businessId;
    }
}
