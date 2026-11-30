import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinColumn,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { Business } from '../../businesses/entities/business.entity';
import { recipeSubCategoryExample } from '../../../common/swagger/examples/recipes/recipe-sub-category.example';
import { recipeExample } from '../../../common/swagger/examples/recipes/recipe.example';
import { RecipeCategoryDto } from '../dto/recipe-category/recipe-category.dto';
import { RecipeSubCategory } from './recipe-sub-category.entity';
import { Recipe } from './recipe.entity';

export type RecipeCategoryEntity = EntityBase<
    RecipeCategory,
    RecipeCategoryDto,
    RecipeCategoryDto
>;

/**
 * Category of {@link Recipe}
 *
 * Example: "Pie", "Pastry", "Drink"
 */
@Entity()
@Unique(['businessId', 'name'])
export class RecipeCategory {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this category belongs to. Set on create and never changed.
     * Restrict: a business that still has recipe categories can't be deleted.
     */
    @ManyToOne(() => Business, { onDelete: 'RESTRICT', nullable: false })
    @JoinColumn({ name: 'businessId' })
    business?: Business;

    /**
     * Scalar FK for `business`.
     */
    @ApiProperty({
        example: 1,
        description: 'The Business this entity belongs to',
    })
    @Column()
    businessId: number;

    @ApiProperty({ example: 'Pie', description: 'The name of the category' })
    @Column()
    name: string;

    /**
     * {@link RecipeSubCategory} of "Pie" could be "Sweet Pie", "Savory Pie"
     */
    @ApiProperty({
        example: [recipeSubCategoryExample(new Set<string>(), true)],
        description: 'List of subcategories under the category',
        type: () => RecipeSubCategory,
        isArray: true,
    })
    @OneToMany(() => RecipeSubCategory, (sub) => sub.parentCategory, {
        cascade: true,
    })
    subCategories: RecipeSubCategory[];

    /**
     * List of {@link Recipe} under the category.
     */
    @ApiProperty({
        example: [recipeExample(new Set<string>(), true)],
        description: 'List of recipes under the category',
        type: () => Recipe,
        isArray: true,
    })
    @OneToMany(() => Recipe, (recipe) => recipe.category)
    recipes: Recipe[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
