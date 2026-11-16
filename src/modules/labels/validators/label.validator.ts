import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateLabelDto } from '../dto/label/create-label.dto';
import { UpdateLabelDto } from '../dto/label/update-label.dto';
import { LabelType } from '../entities/label-type.entity';
import { Label, LabelEntity } from '../entities/label.entity';
import { LabelValidatorIdentity } from './identities/label.validator.identity.interface';

@Injectable()
export class LabelValidator extends ValidatorBase<
    LabelEntity,
    LabelValidatorIdentity
> {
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

    /**
     * A label has no business of its own; it takes its menu item's business,
     * and its label type must be in that business. On create (or any DTO
     * that sends a label type) the label type is checked against the menu
     * item's business — the DTO's menu item, or the stored one. A DTO that
     * changes only the menu item checks it against the stored label type's
     * business instead.
     */
    protected async validateIdentity(
        identity: LabelValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        const stored =
            typeof id === 'number'
                ? await this.repo.findOne({
                      where: { id },
                      relations: { menuItem: true, labelType: true },
                      loadEagerRelations: false,
                  })
                : null;

        if (identity.labelTypeId !== undefined) {
            if (identity.menuItemId !== undefined) {
                await this.helper.enforceExists(
                    identity.menuItemId,
                    this.menuItemRepo,
                    'menuItem',
                    errorMap,
                );
            }
            const menuItemBusinessId = await this.findMenuItemBusinessId(
                identity.menuItemId ?? stored?.menuItem?.id,
            );
            if (menuItemBusinessId != null) {
                await this.helper.enforceSameBusiness(
                    menuItemBusinessId,
                    [
                        {
                            field: 'labelType',
                            repo: this.labelTypeRepo,
                            id: identity.labelTypeId,
                        },
                    ],
                    errorMap,
                );
            } else {
                await this.helper.enforceExists(
                    identity.labelTypeId,
                    this.labelTypeRepo,
                    'labelType',
                    errorMap,
                );
            }
        } else if (identity.menuItemId !== undefined) {
            // Only the menu item changes: it must be in the stored label
            // type's business. With no stored label type (deleted, so the
            // column was set null), only existence is checked.
            const labelTypeBusinessId = stored?.labelType?.businessId;
            if (labelTypeBusinessId != null) {
                await this.helper.enforceSameBusiness(
                    labelTypeBusinessId,
                    [
                        {
                            field: 'menuItem',
                            repo: this.menuItemRepo,
                            id: identity.menuItemId,
                        },
                    ],
                    errorMap,
                );
            } else {
                await this.helper.enforceExists(
                    identity.menuItemId,
                    this.menuItemRepo,
                    'menuItem',
                    errorMap,
                );
            }
        }

        if (identity.menuItemId && identity.labelTypeId) {
            const exists = await this.repo.findOne({
                where: {
                    menuItem: { id: identity.menuItemId },
                    labelType: { id: identity.labelTypeId },
                },
            });
            if (exists && exists.id !== id) {
                errorMap.addError('ALREADY_EXISTS', undefined, ['labelType']);
            }
        }

        return errorMap;
    }

    /** The business of a menu item, or undefined when the id is absent or unknown. */
    private async findMenuItemBusinessId(
        menuItemId: number | undefined,
    ): Promise<number | undefined> {
        if (menuItemId == null) return undefined;
        const item = await this.menuItemRepo.findOne({
            where: { id: menuItemId },
            select: { id: true, businessId: true },
            loadEagerRelations: false,
        });
        return item?.businessId;
    }

    public async resolveIdentity(
        dto: CreateLabelDto | UpdateLabelDto,
        _id: number | string,
    ): Promise<LabelValidatorIdentity> {
        return {
            imageUrl: dto.imageUrl,
            labelTypeId: dto.labelTypeId,
            menuItemId: dto.menuItemId,
        };
    }
}
