import { ApiProperty } from '@nestjs/swagger';
import {
    Check,
    Column,
    Entity,
    JoinColumn,
    ManyToOne,
    OneToMany,
    OneToOne,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';

import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { menuItemExample } from '../../../common/swagger/examples/menu-items/menu-item.example';
import { recipeCategoryExample } from '../../../common/swagger/examples/recipes/recipe-category.example';
import { recipeIngredientExample } from '../../../common/swagger/examples/recipes/recipe-ingredient.example';
import { recipeSubCategoryExample } from '../../../common/swagger/examples/recipes/recipe-sub-category.example';
import { AppUnit } from '../../../common/units';
import { Business } from '../../businesses/entities/business.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RecipeDto } from '../dto/recipe/recipe.dto';
import { RecipeCategory } from './recipe-category.entity';
import { RecipeIngredient } from './recipe-ingredient.entity';
import { RecipeSubCategory } from './recipe-sub-category.entity';

export type RecipeEntity = EntityBase<Recipe, RecipeDto, RecipeDto>;

/**
 * The list of {@link RecipeIngredient} and details of yield, cost, and sales price.
 *
 * A Recipe can map to a {@link MenuItem}, or be used in another Recipe.
 *
 * Belongs to one business. Its category, sub-category, and each ingredient's
 * inventory item or sub-recipe must be in the same business.
 */
@Entity()
@Unique(['businessId', 'name'])
export class Recipe {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this recipe belongs to. Set on create and never changed.
     * Its ingredients have no business column and take this one.
     * Restrict: a business that still has recipes can't be deleted.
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

    @ApiProperty({ example: 'Apple Mix', description: 'Name of the recipe' })
    @Column()
    name: string;

    /**
     * The {@link MenuItem} that this recipe produces.
     */
    @ApiProperty({
        example: menuItemExample(new Set<string>(), true),
        description: 'The referenced MenuItem if this recipe produces one.',
        type: MenuItem,
        nullable: true,
    })
    @OneToOne(() => MenuItem, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn()
    producedMenuItem: MenuItem | null = null;

    /**
     * The total unit amount of the batchResultUnitOfMeaure property produced by the recipe.
     * - Examples:
     * - 5(batchResultQuantity) pounds of berry mix
     * - 1(batchResultQuantity) unit of Blueberry Pie.
     */
    @ApiProperty({
        example: 3,
        description:
            'The total unit amout of the batchResultUnitOfMeaure property produced by the recipe.',
        type: 'number',
        format: 'decimal',
        nullable: true,
    })
    @Column({ nullable: true, type: 'float' })
    @Check(`"batchResultQuantity" >= 1`)
    batchResultQuantity: number | null = null;

    /**
     * The unit symbol that describes the total yield the recipe produces.
     *
     * - Examples:
     * - 5 lb of berry mix
     * - 1 ea of Blueberry Pie.
     */
    @ApiProperty({
        example: 'oz',
        description:
            'The unit symbol that describes the total yield the recipe produces.',
        type: 'string',
        nullable: true,
    })
    @Column({ nullable: true, type: 'varchar' })
    batchResultUnit: AppUnit | null = null;

    /**
     * A unit amount of the servingSizeUnit property that is a subset of the batchResultQuantity property.
     *
     * When a recipe produces an item(or items) that are sold in pieces of the yield.
     *
     * Example:
     * - A recipe for Banana Bread produces a loaf, and is then sold by the slice.
     * - 1 loaf could have a serving size of say 8(servingSizeQuantity) units.
     */
    @ApiProperty({
        example: 4,
        description:
            'A unit amount of the servingSizeUnit property that is a subset of the batchResultQuantity property.',
        type: 'number',
        format: 'decimal',
        nullable: true,
    })
    @Column({ nullable: true, type: 'float' })
    @Check(`"servingSizeQuantity" >= 1`)
    servingSizeQuantity: number | null = null;

    /**
     * The unit symbol that describes the total sellable portions of the recipe's yield.
     * Example:
     * - A recipe for Banana Bread produces a loaf, and is then sold by the slice.
     * - 1 loaf could have a serving size of say 8 units(servingSizeUnit).
     */
    @ApiProperty({
        example: 'oz',
        description:
            'The unit symbol that describes the total sellable portions of the recipes yield',
        type: 'string',
        nullable: true,
    })
    @Column({ nullable: true, type: 'varchar' })
    servingSizeUnit: AppUnit | null = null;

    /**
     * The set price per servingSizeQuantity.
     */
    @ApiProperty({
        example: '34.99',
        description: 'The set price per servingSizeQuantity.',
        type: 'number',
        format: 'decimal',
        nullable: true,
    })
    @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
    @Check(`"salesPrice" >= 0`)
    salesPrice: string | null = null;

    /*
      * A recipe with isIngredient set to true doesn't directly make a MenuItem, but is an ingredient to another recipe.
  
      * Recipe "Apple Mix", is not a direct MenuItem, but is an ingredient to Recipes such as "Classic Apple", "Apple Crumb"
      */
    @ApiProperty({
        example: false,
        description:
            'A flag for if a recipe is used as an ingredient in other recipes',
    })
    @Column({ default: false })
    isIngredient: boolean = false;

    /**
     * The {@link RecipeCategory}, such as "Pie" or"Pastry"
     */
    @ApiProperty({
        example: recipeCategoryExample(new Set<string>(), true),
        description: 'The category of the recipe',
        type: () => RecipeCategory,
        nullable: true,
    })
    @ManyToOne(() => RecipeCategory, (category) => category.recipes, {
        nullable: true,
        onDelete: 'SET NULL',
    })
    category: RecipeCategory | null = null;

    /**
     * The {@link RecipeSubCategory} of {@link RecipeCategory}, such as "Sweet Pie" or "Savory Pie", of RecipeCategory Pie.
     */
    @ApiProperty({
        example: recipeSubCategoryExample(new Set<string>(), true),
        description: 'The sub category of the recipe',
        type: () => RecipeSubCategory,
        nullable: true,
    })
    @ManyToOne(() => RecipeSubCategory, (subCategory) => subCategory.recipes, {
        nullable: true,
        onDelete: 'SET NULL',
    })
    subCategory: RecipeSubCategory | null = null;

    /**
     * A list of {@link RecipeIngredient} to make a Recipe. Can reference a {@link InventoryItem} or another recipe as the ingredient.
     *
     * Can be an {@link InventoryItem}: almonds sliced, (quantity), (unit of measure)
     *
     * Or a Recipe: Apple Mix, (quantity), (unit of measure),
     * where the recipe Apple Mix holds ingredients of other inventory items or other recipes
     */
    @ApiProperty({
        example: [recipeIngredientExample(new Set<string>(), false)],
        description: 'A list of ingredients for the recipe',
        type: () => RecipeIngredient,
        isArray: true,
    })
    @OneToMany(
        () => RecipeIngredient,
        (ingredient) => ingredient.parentRecipe,
        {
            cascade: true,
        },
    )
    ingredients: RecipeIngredient[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
