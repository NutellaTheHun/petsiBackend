import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Business } from '../businesses/entities/business.entity';
import { InventoryItem } from '../inventory-items/entities/inventory-item.entity';
import { InventoryItemsModule } from '../inventory-items/inventory-items.module';
import { MenuItem } from '../menu-items/entities/menu-item.entity';
import { MenuItemsModule } from '../menu-items/menu-items.module';
import { RequestContextModule } from '../request-context/request-context.module';
import { RecipeCategoryController } from './controllers/recipe-category.controller';
import { RecipeIngredientController } from './controllers/recipe-ingredient.controller';
import { RecipeSubCategoryController } from './controllers/recipe-sub-category.controller';
import { RecipeController } from './controllers/recipe.controller';
import { RecipeCategory } from './entities/recipe-category.entity';
import { RecipeIngredient } from './entities/recipe-ingredient.entity';
import { RecipeSubCategory } from './entities/recipe-sub-category.entity';
import { Recipe } from './entities/recipe.entity';
import { RecipeCategoryService } from './services/recipe-category.service';
import { RecipeIngredientService } from './services/recipe-ingredient.service';
import { RecipeSubCategoryService } from './services/recipe-sub-category.service';
import { RecipeService } from './services/recipe.service';
import { RecipeTestUtil } from './utils/recipe-test.util';
import { RecipeCategoryValidator } from './validators/recipe-category.validator';
import { RecipeValidator } from './validators/recipe.valdiator';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            Business,
            Recipe,
            RecipeCategory,
            RecipeSubCategory,
            RecipeIngredient,
            InventoryItem,
            MenuItem,
        ]),
        InventoryItemsModule,
        MenuItemsModule,
        CacheModule.register(),
        RequestContextModule,
    ],
    controllers: [
        RecipeController,
        RecipeCategoryController,
        RecipeSubCategoryController,
        RecipeIngredientController,
    ],
    providers: [
        RecipeService,
        RecipeCategoryService,
        RecipeSubCategoryService,
        RecipeIngredientService,

        RecipeValidator,
        RecipeCategoryValidator,

        RecipeTestUtil,
    ],
    exports: [
        RecipeService,
        RecipeCategoryService,
        RecipeSubCategoryService,
        RecipeIngredientService,

        RecipeTestUtil,
    ],
})
export class RecipesModule {}
