import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { recipeCategoryExample } from '../../../common/swagger/examples/recipes/recipe-category.example';
import { recipeExample } from '../../../common/swagger/examples/recipes/recipe.example';
import { RecipeCategory } from './recipe-category.entity';
import { Recipe } from './recipe.entity';

/** Read-only: sub-categories are written only through their category's `subCategories` array. */
export type RecipeSubCategoryEntity = EntityBase<RecipeSubCategory, never>;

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
