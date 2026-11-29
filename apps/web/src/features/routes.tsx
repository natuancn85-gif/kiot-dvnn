/**
 * Trang của các module nghiệp vụ (S07 trở đi thêm vào đây): đường dẫn → màn hình.
 * Đường dẫn có trong menu (lib/menu.ts) tự được chặn theo quyền của mục menu.
 */
import type { ReactNode } from 'react'
import { PriceBooksPage } from './catalog/PriceBooksPage'
import { ProductsPage } from './catalog/ProductsPage'

export const FEATURE_ROUTES: Record<string, ReactNode> = {
  '/products': <ProductsPage />,
  '/price-books': <PriceBooksPage />,
}
