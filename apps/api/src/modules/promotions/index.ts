/** Giao diện công khai của module promotions (Gói 2). Module khác CHỈ import từ file này. */
export { PromotionsModule } from './promotions.module'
export { PromotionsService } from './promotions.service'
export { PromotionQuery, toPromotion, type VoucherForSale } from './promotion.query'
