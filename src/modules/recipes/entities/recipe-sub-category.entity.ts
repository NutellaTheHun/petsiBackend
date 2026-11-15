import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinColumn,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { NestedEntityBase } from '../../../common/base/entity.base';
import { Business } from '../../businesses/entities/business.entity';
import { recipeCategoryExample } from '../../../common/swagger/examples/recipes/recipe-category.example';
import { recipeExample } from '../../../common/swagger/examples/recipes/recipe.example';
import { CreateRecipeSubCategoryDto } from '../dto/recipe-sub-category/create-recipe-sub-category.dto';
import { NestedCreateRecipeSubCategoryDto } from '../dto/recipe-sub-category/nested-create-recipe-sub-category.dto';
import { NestedUpdateRecipeSubCategoryDto } from '../dto/recipe-sub-category/nested-update-recipe-sub-category.dto';
import { UpdateRecipeSubCategoryDto } from '../dto/recipe-sub-category/update-recipe-sub-category.dto';
import { RecipeCategory } from './recipe-category.entity';
import { Recipe } from './recipe.entity';

export type RecipeSubCategoryEntity = NestedEntityBase<
    RecipeSubCategory,
    CreateRecipeSubCategoryDto,
    UpdateRecipeSubCategoryDto,
    NestedCreateRecipeSubCategoryDto,
    NestedUpdateRecipeSubCategoryDto
>;

/**
 * A category within a {@link RecipeCategory}
 *
 * Such as "Scone" or "Muffin" within the "Pastry" category.
 */
@Entity()
export class RecipeSubCategory {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this sub-category belongs to, which must be its parent
     * category's business. Set on create and never changed. Restrict: a
     * business that still has recipe sub-categories can't be deleted.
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

    @ApiProperty({
        example: 'Savory Pie',
        description: 'Name of the subcategory',
    })
    @Column()
    name: string;

    /**
     * Recipes belonging to the sub-category.
     */
    @ApiProperty({
        example: [recipeExample(new Set<string>(), true)],
        description: 'List of Recipes under the subcategory',
        type: () => Recipe,
        isArray: true,
    })
    @OneToMany(() => Recipe, (recipe) => recipe.subCategory)
    recipes: Recipe[];

    /**
     * The owning category
     *
     * For sub-categories "Sweet Pie" and "Savory Pie", "Pie" would be the parent {@link RecipeCategory}.
     */
    @ApiProperty({
        example: recipeCategoryExample(new Set<string>(), true),
        description: 'Category this subcategory is for',
        type: () => RecipeCategory,
    })
    @ManyToOne(() => RecipeCategory, {
        onDelete: 'CASCADE',
        orphanedRowAction: 'delete',
    })
    parentCategory: RecipeCategory;
}
