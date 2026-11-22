import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinColumn,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { Business } from '../../businesses/entities/business.entity';
import { recipeCategoryExample } from '../../../common/swagger/examples/recipes/recipe-category.example';
import { recipeExample } from '../../../common/swagger/examples/recipes/recipe.example';
import { RecipeCategory } from './recipe-category.entity';
import { Recipe } from './recipe.entity';

/** Read-only: sub-categories are written only through their category's `subCategories` array. */
export type RecipeSubCategoryEntity = EntityBase<
    RecipeSubCategory,
    never,
    never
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
     * Recipes belonging to the sub-category. Deleting the sub-category leaves
     * them in place with no sub-category (`SET NULL` on the recipe side).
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
        // removed sub-categories are deleted by id in `syncChildren` only
        orphanedRowAction: 'disable',
    })
    parentCategory: RecipeCategory;
}
