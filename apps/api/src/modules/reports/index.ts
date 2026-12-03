/** Giao diện công khai của module reports (S17). Module khác CHỈ import từ file này. */
export { ReportsModule } from './reports.module'
export { ReportsService, type PeriodSummary } from './reports.service'
export type { ReportScope } from './scope'
// CR-037: số liệu gốc cho sổ sách / tờ khai thuế (module accounting).
export {
  TaxBooksQuery,
  type RevenueByCategoryRow,
  type CashBookLine,
  type ExpenseLine,
} from './tax-books.query'
