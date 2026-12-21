/**
 * Trang của các module nghiệp vụ (S07 trở đi thêm vào đây): đường dẫn → màn hình.
 * Đường dẫn có trong menu (lib/menu.ts) tự được chặn theo quyền của mục menu.
 */
import { lazy, type ReactNode } from 'react'

// Tải trang khi cần (chia nhỏ gói JS → mở web lần đầu nhanh hơn).
const CashbookPage = lazy(() => import('./cashbook/CashbookPage').then((m) => ({ default: m.CashbookPage })))
const PriceBooksPage = lazy(() =>
  import('./catalog/PriceBooksPage').then((m) => ({ default: m.PriceBooksPage })),
)
const ProductsPage = lazy(() => import('./catalog/ProductsPage').then((m) => ({ default: m.ProductsPage })))
const IssueEditorPage = lazy(() =>
  import('./inventory/IssuesPage').then((m) => ({ default: m.IssueEditorPage })),
)
const IssueListPage = lazy(() => import('./inventory/IssuesPage').then((m) => ({ default: m.IssueListPage })))
const StockCardPage = lazy(() =>
  import('./inventory/StockCardPage').then((m) => ({ default: m.StockCardPage })),
)
const StockPage = lazy(() => import('./inventory/StockPage').then((m) => ({ default: m.StockPage })))
const StocktakeEditorPage = lazy(() =>
  import('./inventory/StocktakeEditorPage').then((m) => ({ default: m.StocktakeEditorPage })),
)
const StocktakesPage = lazy(() =>
  import('./inventory/StocktakesPage').then((m) => ({ default: m.StocktakesPage })),
)
const TransferEditorPage = lazy(() =>
  import('./inventory/TransfersPage').then((m) => ({ default: m.TransferEditorPage })),
)
const TransfersPage = lazy(() =>
  import('./inventory/TransfersPage').then((m) => ({ default: m.TransfersPage })),
)
const CustomerGroupsPage = lazy(() =>
  import('./partners/CustomerGroupsPage').then((m) => ({ default: m.CustomerGroupsPage })),
)
const PromotionsPage = lazy(() =>
  import('./sales/PromotionsPage').then((m) => ({ default: m.PromotionsPage })),
)
const VouchersPage = lazy(() => import('./sales/PromotionsPage').then((m) => ({ default: m.VouchersPage })))
const CustomersPage = lazy(() =>
  import('./partners/CustomersPage').then((m) => ({ default: m.CustomersPage })),
)
const SuppliersPage = lazy(() =>
  import('./partners/SuppliersPage').then((m) => ({ default: m.SuppliersPage })),
)
const PurchaseReceiptsPage = lazy(() =>
  import('./purchasing/PurchaseReceiptsPage').then((m) => ({ default: m.PurchaseReceiptsPage })),
)
const PurchaseReturnEditorPage = lazy(() =>
  import('./purchasing/PurchaseReturnsPage').then((m) => ({ default: m.PurchaseReturnEditorPage })),
)
const AnalysisPage = lazy(() => import('./reports/AnalysisPage').then((m) => ({ default: m.AnalysisPage })))
const PurchaseOrdersPage = lazy(() =>
  import('./purchasing/PurchaseOrdersPage').then((m) => ({ default: m.PurchaseOrdersPage })),
)
const PurchaseReturnsPage = lazy(() =>
  import('./purchasing/PurchaseReturnsPage').then((m) => ({ default: m.PurchaseReturnsPage })),
)
const ReceiptEditorPage = lazy(() =>
  import('./purchasing/ReceiptEditorPage').then((m) => ({ default: m.ReceiptEditorPage })),
)
const BusinessResultPage = lazy(() =>
  import('./reports/BusinessResultPage').then((m) => ({ default: m.BusinessResultPage })),
)
const CancelledDocsPage = lazy(() =>
  import('./reports/CancelledDocsPage').then((m) => ({ default: m.CancelledDocsPage })),
)
const DebtAgingPage = lazy(() =>
  import('./reports/DebtAgingPage').then((m) => ({ default: m.DebtAgingPage })),
)
const PartnerReportPage = lazy(() =>
  import('./reports/PartnerReportPage').then((m) => ({ default: m.PartnerReportPage })),
)
const EndOfDayPage = lazy(() => import('./reports/EndOfDayPage').then((m) => ({ default: m.EndOfDayPage })))
const SalesReportPage = lazy(() =>
  import('./reports/SalesReportPage').then((m) => ({ default: m.SalesReportPage })),
)
const InvoicesPage = lazy(() => import('./sales/InvoicesPage').then((m) => ({ default: m.InvoicesPage })))
const StockMovementReportPage = lazy(() =>
  import('./reports/StockMovementReportPage').then((m) => ({ default: m.StockMovementReportPage })),
)
const OrdersPage = lazy(() => import('./sales/OrdersPage').then((m) => ({ default: m.OrdersPage })))
const ReturnEditorPage = lazy(() =>
  import('./sales/ReturnsPage').then((m) => ({ default: m.ReturnEditorPage })),
)
const ReturnsPage = lazy(() => import('./sales/ReturnsPage').then((m) => ({ default: m.ReturnsPage })))
const ShiftsPage = lazy(() => import('./sales/ShiftsPage').then((m) => ({ default: m.ShiftsPage })))
const NegativeAlertsPage = lazy(() =>
  import('./sync/OfflinePages').then((m) => ({ default: m.NegativeAlertsPage })),
)
const OfflineIssuesPage = lazy(() =>
  import('./sync/OfflinePages').then((m) => ({ default: m.OfflineIssuesPage })),
)

// CR-037: Thuế & Kế toán
const EInvoicesPage = lazy(() =>
  import('./accounting/EInvoicesPage').then((m) => ({ default: m.EInvoicesPage })),
)
const EInvoiceAccountsPage = lazy(() =>
  import('./accounting/EInvoiceAccountsPage').then((m) => ({ default: m.EInvoiceAccountsPage })),
)
const TaxBooksPage = lazy(() =>
  import('./accounting/TaxBooksPage').then((m) => ({ default: m.TaxBooksPage })),
)
const TaxDeclarationsPage = lazy(() =>
  import('./accounting/TaxDeclarationsPage').then((m) => ({ default: m.TaxDeclarationsPage })),
)
const TaxSettingsPage = lazy(() =>
  import('./accounting/TaxSettingsPage').then((m) => ({ default: m.TaxSettingsPage })),
)
// NV1 (CR-038): nhân viên.
const EmployeesPage = lazy(() => import('./hr/EmployeesPage').then((m) => ({ default: m.EmployeesPage })))
const SchedulePage = lazy(() => import('./hr/TimekeepingPage').then((m) => ({ default: m.SchedulePage })))
const TimesheetPage = lazy(() => import('./hr/TimekeepingPage').then((m) => ({ default: m.TimesheetPage })))
const PaysheetsPage = lazy(() => import('./hr/PaysheetsPage').then((m) => ({ default: m.PaysheetsPage })))
const CommissionPage = lazy(() => import('./hr/CommissionPage').then((m) => ({ default: m.CommissionPage })))

export const FEATURE_ROUTES: Record<string, ReactNode> = {
  '/products': <ProductsPage />,
  '/price-books': <PriceBooksPage />,
  '/suppliers': <SuppliersPage />,
  '/customers': <CustomersPage />,
  '/customer-groups': <CustomerGroupsPage />,
  '/promotions': <PromotionsPage />,
  '/vouchers': <VouchersPage />,
  '/reports/debt': <DebtAgingPage />,
  '/reports/customers': <PartnerReportPage key="customer" kind="customer" />,
  '/reports/suppliers': <PartnerReportPage key="supplier" kind="supplier" />,
  '/reports/end-of-day': <EndOfDayPage />,
  '/reports/analysis': <AnalysisPage />,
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
  '/purchase-orders': <PurchaseOrdersPage />,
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
  '/accounting/einvoices': <EInvoicesPage />,
  '/accounting/einvoice-accounts': <EInvoiceAccountsPage />,
  '/accounting/books': <TaxBooksPage />,
  '/accounting/declarations': <TaxDeclarationsPage />,
  '/accounting/tax-settings': <TaxSettingsPage />,
  '/employees': <EmployeesPage />,
  '/employees/schedule': <SchedulePage />,
  '/employees/timesheet': <TimesheetPage />,
  '/employees/paysheets': <PaysheetsPage />,
  '/employees/commission': <CommissionPage />,
}
