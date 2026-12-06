/** Giao diện công khai của module catalog (S07). Module khác CHỈ import từ file này. */
export { CatalogModule } from './catalog.module'
export { CatalogQuery, PriceQuery, type FormulaComponent, type ProductForDocument } from './catalog.query'
export { ProductsService, type ProductDto, type ProductInput, type UnitDto } from './products.service'
export { PriceBooksService, type PriceBookDto } from './price-books.service'
export { PriceBookUpdater } from './price-updater'
export { PriceSources, type LastPurchaseSource } from './price-sources'
export {
  applyFormula,
  roundPrice,
  computeLevels,
  type Rounding,
  type FormulaType,
  type BaseSource,
} from './pricing'
export { serialsForLines, type SerialLineIn } from './serial-rules'
export { productMatchSql, productRankSql } from './search-sql'
export { assertProductInScope, productsInScope } from './product-group-scope'
