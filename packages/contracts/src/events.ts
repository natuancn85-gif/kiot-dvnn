/** Sự kiện outbox (hợp đồng tích hợp mục 7) — gửi sau commit, bên nhận chịu được nhận trùng. */
export const EVENT_TYPES = [
  'document.posted',
  'document.cancelled',
  'stock.negative_after_sync',
  'stock.recovered',
  'transfer.discrepancy_reported',
  'customer.purchase_recorded',
  'notification.requested',
  'einvoice.issue_requested',
] as const
export type EventType = (typeof EVENT_TYPES)[number]
export interface OutboxEvent<P = Record<string, unknown>> {
  type: EventType
  payload: P
  dedupeKey?: string
}

/** Chỉ số tổng hợp ngày (daily_branch_metrics.metric). */
export const DAILY_METRICS = [
  'INVOICE_COUNT',
  'REVENUE_PRE_TAX',
  'DISCOUNT',
  'SURCHARGE',
  'RETURN_COUNT',
  'RETURN_VALUE',
  'PAYMENT',
  'DEBT_INCREASE',
  'CANCELLED_COUNT',
  'PURCHASE_VALUE',
  'PURCHASE_COUNT',
] as const
export type DailyMetric = (typeof DAILY_METRICS)[number]
