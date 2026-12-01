import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { ProductImportExportService } from './import-export.service'
import { PriceBookUpdater } from './price-updater'
import { PriceBooksController } from './price-books.controller'
import { PriceBooksService } from './price-books.service'
import { ProductsController } from './products.controller'
import { ProductsService } from './products.service'
import { TaxonomyController } from './taxonomy.controller'

/** Hàng hóa & bảng giá (S07). */
@Module({
  imports: [PlatformModule],
  controllers: [TaxonomyController, ProductsController, PriceBooksController],
  providers: [ProductsService, ProductImportExportService, PriceBooksService, PriceBookUpdater],
  exports: [ProductsService, PriceBooksService, PriceBookUpdater],
})
export class CatalogModule {}
