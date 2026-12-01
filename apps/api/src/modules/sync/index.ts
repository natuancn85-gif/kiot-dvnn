/** Giao diện công khai của module sync (S11). Module khác CHỈ import từ file này. */
export { SyncModule } from './sync.module'
export {
  CatalogSyncService,
  type ChangesPage,
  type SyncEntity,
  type SyncSession,
} from './catalog-sync.service'
export {
  OfflineInvoicesService,
  type OfflineResultItem,
  type OfflineIssueDto,
} from './offline-invoices.service'
