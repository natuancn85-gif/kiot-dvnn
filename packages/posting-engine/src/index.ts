/**
 * Bộ ghi sổ — nơi DUY NHẤT ghi sổ kho, công nợ, quỹ, điểm, tổng hợp ngày (12 §2.2; hợp đồng mục 4).
 */
export * from './types'
export { PostingEngine, type PostingEngineOptions, nextSuffixCode, stableStringify } from './engine'
export { orderLocks, mergeLockKeys, lockSequence, type OrderedLocks } from './lock-order'
export { buildStockLines, checkStockAvailable, partnerDebtAfter, type StockLineInput } from './snapshot'
export {
  applyDocSerials,
  chuanSerial,
  revertDocSerials,
  serialsOfDoc,
  type SerialMove,
  type SerialStatus,
} from './serials'
export { allocateOldestFirst, type OpenItem, type DebtAllocation } from './debt'
export * from './providers'
export {
  StockQuery,
  PartnerQuery,
  CashQuery,
  type Queryable,
  type OnHandRow,
  type StockMovementView,
  type PartnerLedgerView,
  type CustomerStatsView,
  type AgingRow,
  type CashVoucherView,
} from './queries'
export {
  OutboxDispatcher,
  BullMqOutboxSink,
  DirectOutboxSink,
  type OutboxSink,
  type OutboxMessage,
  type OutboxDispatcherOptions,
} from './outbox'
export {
  InvariantRegistry,
  defaultInvariants,
  invariant1Stock,
  invariant3Value,
  invariant4Debt,
  invariant5Fund,
  invariant7Daily,
  invariant9Replay,
  invariant9bDerived,
  type InvariantCheck,
  type InvariantProblem,
} from './invariants'
export { enqueueCostRecalc } from './recalc-queue'
export {
  CostRecalcWorker,
  type CostRecalcWorkerOptions,
  RECALC_INLINE_LIMIT,
  RECALC_BATCH,
  type RecalcTarget,
  type InlineRecalcResult,
  recalcInline,
  branchLockedAt,
  registerRecalcRule,
  type RecalcDocRule,
} from './recalc'
export { TIME_CHANGE_DOC_TYPES, type TimeChangeMeta, type TimeChangeInfo } from './time-change'
export { activeReturnCodes } from './child-docs'
