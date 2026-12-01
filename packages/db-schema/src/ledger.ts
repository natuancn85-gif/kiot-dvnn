/**
 * Bảng sổ — CHỈ packages/posting-engine (và test-kit, reports) được import file này.
 * Luật dependency-cruiser "only-posting-engine-writes-ledger" chặn nơi khác.
 */
export {
  stockMovements,
  stockBalances,
  branchCosts,
  lotBalances,
  partnerLedger,
  debtAllocations,
  openDebtItems,
  customerStats,
  supplierStats,
  cashVouchers,
  fundDaily,
  pointLedger,
  dailyProductStats,
  dailyBranchMetrics,
  outboxEvents,
  processedClientEvents,
  costRecalcQueue,
  syncTombstones,
  postedDocuments,
  postedDocMetrics,
  customerSaleEntries,
  lineReturnEntries,
} from './generated/schema'
export { LEDGER_TABLES } from './ledger-tables'
