import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    OneToMany,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { templateMenuItemExample } from '../../../common/swagger/examples/templates/template-menu-item.example';
import { TemplateDto } from '../dto/template/template.dto';
import { TemplateMenuItem } from './template-menu-item.entity';

export type TemplateEntity = EntityBase<Template, TemplateDto>;

/**
 * A list of {@link TemplateMenuItem} to build forms used for baking lists.
 *
 * Per buisness logic, templates display either pie or pastry products.
 *
 * Global: the name is unique across the table, and rows may reference any
 * menu item.
 */
@Entity()
@Unique(['name'])
export class Template {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * Example: "Summer Pies", "Spring Pastries"
     */
    @ApiProperty({
        example: 'Spring Pies',
        description: 'Name of the template',
    })
    @Column()
    name: string;

    /**
     * List of {@link TemplateMenuItem} that describe the form structure.
     */
    @ApiProperty({
        example: [templateMenuItemExample(new Set<string>(), false)],
        description:
            'A list of template items representing the rows of the printed template',
        type: () => TemplateMenuItem,
        isArray: true,
    })
    @OneToMany(
        () => TemplateMenuItem,
        (templateItem) => templateItem.parentTemplate,
        { cascade: true },
    )
    templateMenuItems: TemplateMenuItem[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
