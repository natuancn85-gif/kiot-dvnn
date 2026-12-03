/**
 * Trang của các module nghiệp vụ (S07 trở đi thêm vào đây): đường dẫn → màn hình.
 * Đường dẫn có trong menu (lib/menu.ts) tự được chặn theo quyền của mục menu.
 */
import type { ReactNode } from 'react'
import { CashbookPage } from './cashbook/CashbookPage'
import { PriceBooksPage } from './catalog/PriceBooksPage'
import { ProductsPage } from './catalog/ProductsPage'
import { IssueEditorPage, IssueListPage } from './inventory/IssuesPage'
import { StockCardPage } from './inventory/StockCardPage'
import { StockPage } from './inventory/StockPage'
import { StocktakeEditorPage } from './inventory/StocktakeEditorPage'
import { StocktakesPage } from './inventory/StocktakesPage'
import { TransferEditorPage, TransfersPage } from './inventory/TransfersPage'
import { CustomerGroupsPage } from './partners/CustomerGroupsPage'
import { PromotionsPage, VouchersPage } from './sales/PromotionsPage'
import { CustomersPage } from './partners/CustomersPage'
import { SuppliersPage } from './partners/SuppliersPage'
import { PurchaseReceiptsPage } from './purchasing/PurchaseReceiptsPage'
import { PurchaseReturnEditorPage, PurchaseReturnsPage } from './purchasing/PurchaseReturnsPage'
import { ReceiptEditorPage } from './purchasing/ReceiptEditorPage'
import { BusinessResultPage } from './reports/BusinessResultPage'
import { CancelledDocsPage } from './reports/CancelledDocsPage'
import { DebtAgingPage } from './reports/DebtAgingPage'
import { EndOfDayPage } from './reports/EndOfDayPage'
import { SalesReportPage } from './reports/SalesReportPage'
import { InvoicesPage } from './sales/InvoicesPage'
import { StockMovementReportPage } from './reports/StockMovementReportPage'
import { OrdersPage } from './sales/OrdersPage'
import { ReturnEditorPage, ReturnsPage } from './sales/ReturnsPage'
import { ShiftsPage } from './sales/ShiftsPage'
import { NegativeAlertsPage, OfflineIssuesPage } from './sync/OfflinePages'

export const FEATURE_ROUTES: Record<string, ReactNode> = {
  '/products': <ProductsPage />,
  '/price-books': <PriceBooksPage />,
  '/suppliers': <SuppliersPage />,
  '/customers': <CustomersPage />,
  '/customer-groups': <CustomerGroupsPage />,
  '/promotions': <PromotionsPage />,
  '/vouchers': <VouchersPage />,
  '/reports/debt': <DebtAgingPage />,
  '/reports/end-of-day': <EndOfDayPage />,
  '/reports/sales': <SalesReportPage key="sales" />,
  '/reports/inventory': <StockMovementReportPage />,
  '/reports/profit': <SalesReportPage key="profit" profit />,
  '/reports/business-result': <BusinessResultPage />,
  '/reports/cancelled': <CancelledDocsPage />,
  '/reports/negative-stock': <NegativeAlertsPage />,
  '/reports/offline-review': <OfflineIssuesPage key="review" />,
  '/reports/offline-errors': <OfflineIssuesPage key="errors" errors />,
  '/cashbook': <CashbookPage />,
  '/purchase-receipts': <PurchaseReceiptsPage />,
  '/purchase-receipts/new': <ReceiptEditorPage />,
  '/purchase-receipts/:id/edit': <ReceiptEditorPage />,
  '/invoices': <InvoicesPage />,
  '/orders': <OrdersPage />,
  '/returns': <ReturnsPage />,
  '/shifts': <ShiftsPage />,
  '/returns/new': <ReturnEditorPage />,
  '/purchase-returns': <PurchaseReturnsPage />,
  '/purchase-returns/new': <PurchaseReturnEditorPage />,
  '/inventory/stock': <StockPage />,
  '/inventory/stock-card': <StockCardPage />,
  '/stocktakes': <StocktakesPage />,
  '/stocktakes/:id': <StocktakeEditorPage />,
  '/disposals': <IssueListPage key="XH" kind="XH" />,
  '/disposals/new': <IssueEditorPage key="XH-new" kind="XH" />,
  '/disposals/:id/edit': <IssueEditorPage key="XH-edit" kind="XH" />,
  '/internal-issues': <IssueListPage key="XD" kind="XD" />,
  '/internal-issues/new': <IssueEditorPage key="XD-new" kind="XD" />,
  '/internal-issues/:id/edit': <IssueEditorPage key="XD-edit" kind="XD" />,
  '/transfers': <TransfersPage />,
  '/transfers/new': <TransferEditorPage key="new" />,
  '/transfers/:id/edit': <TransferEditorPage key="edit" />,
}
