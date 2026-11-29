/**
 * Kho dữ liệu trên máy bán (IndexedDB qua Dexie) — S06 tạo sẵn, rỗng:
 * - danh mục đệm (S12 đồng bộ gia tăng theo txid — 12 §6.5),
 * - hóa đơn dở (tab giữ khi tải lại trang — 04 C1),
 * - hàng đợi hóa đơn offline (S19 — QĐ-03, QĐ-08).
 * Tiền / SL / giá lưu dạng CHUỖI.
 */
import Dexie, { type EntityTable } from 'dexie'

export interface CachedProduct {
  id: string
  code: string
  name: string
  barcodes: string[]
  unitName: string
  txid: string
  data: Record<string, unknown>
}
export interface CachedPrice {
  /** `${priceBookId}:${productId}` */
  key: string
  priceBookId: string
  productId: string
  price: string
  txid: string
}
export interface CachedCustomer {
  id: string
  branchId: string
  code: string
  name: string
  phone: string | null
  txid: string
  data: Record<string, unknown>
}
export interface DraftLine {
  lineId: string
  productId: string
  qty: string
  unitPrice: string
  discount: string
  note?: string
}
export interface DraftInvoice {
  id: string
  userId: string
  branchId: string
  title: string
  customerId: string | null
  priceBookId: string | null
  lines: DraftLine[]
  updatedAt: string
}
export interface QueuedInvoice {
  /** client_uuid */
  id: string
  /** HDO-<mã máy>-<số> */
  code: string
  deviceSeq: number
  body: Record<string, unknown>
  createdAt: string
  status: 'PENDING' | 'SENDING' | 'SENT' | 'ERROR'
  lastError?: string
}
export interface MetaRow {
  key: string
  value: string
}

export class PosDb extends Dexie {
  products!: EntityTable<CachedProduct, 'id'>
  prices!: EntityTable<CachedPrice, 'key'>
  customers!: EntityTable<CachedCustomer, 'id'>
  drafts!: EntityTable<DraftInvoice, 'id'>
  queue!: EntityTable<QueuedInvoice, 'id'>
  meta!: EntityTable<MetaRow, 'key'>

  constructor(name = 'kiot-pos') {
    super(name)
    this.version(1).stores({
      products: 'id, code, name, *barcodes, txid',
      prices: 'key, priceBookId, productId, txid',
      customers: 'id, branchId, code, phone, name, txid',
      drafts: 'id, [userId+branchId], updatedAt',
      queue: 'id, &code, status, createdAt',
      meta: 'key',
    })
  }
}

export const db = new PosDb()

/** Hóa đơn dở của người + chi nhánh (tạo "Hóa đơn 1" nếu chưa có). */
export async function loadDrafts(userId: string, branchId: string): Promise<DraftInvoice[]> {
  const list = await db.drafts.where({ userId, branchId }).sortBy('updatedAt')
  if (list.length) return list
  const first: DraftInvoice = newDraft(userId, branchId, 1)
  await db.drafts.put(first)
  return [first]
}

export function newDraft(userId: string, branchId: string, n: number): DraftInvoice {
  return {
    id: crypto.randomUUID(),
    userId,
    branchId,
    title: `Hóa đơn ${n}`,
    customerId: null,
    priceBookId: null,
    lines: [],
    updatedAt: new Date().toISOString(),
  }
}

export const pendingCount = () => db.queue.where('status').anyOf('PENDING', 'SENDING', 'ERROR').count()
