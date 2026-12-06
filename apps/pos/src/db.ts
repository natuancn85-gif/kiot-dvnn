/**
 * Kho dữ liệu trên máy bán (IndexedDB qua Dexie):
 * - `rows`: danh mục đệm — nguyên dòng các bảng đồng bộ (12 §6.5), khóa `<bảng>|<khóa chính>`; số giữ dạng CHUỖI,
 * - `drafts`: hóa đơn dở (tab giữ khi tải lại trang — 04 C1),
 * - `queue`: hàng đợi hóa đơn offline (S19 — QĐ-03, QĐ-08): gửi theo `deviceSeq` tăng dần, giữ cả bản in + số trừ tồn đệm,
 * - `meta`: mốc đồng bộ, độ lệch đồng hồ, bảng giá vừa dùng…
 */
import Dexie, { type EntityTable } from 'dexie'

export interface CatalogRow {
  /** `${entity}|${khóa chính nối bằng |}` */
  k: string
  entity: string
  data: Record<string, unknown>
}
export interface DraftLine {
  lineId: string
  productId: string
  qty: string
  /** null = giá bảng giá. */
  unitPrice: string | null
  /** Giảm giá dòng: VNĐ hoặc %. */
  discount: string
  discountIsRatio: boolean
  /** "Giá bán" sau giảm cho 1 đơn vị (KV-008) — có thì giảm giá dòng = (đơn giá − giá bán) × SL, bỏ qua `discount`. */
  salePrice?: string
  /** Gói 5: giá đã chốt trên phiếu đặt — giữ giá này không cần quyền sửa giá. */
  orderPrice?: string
  /** Ghi chú dòng (KV-009) — gửi `lines[].note`, in ra hóa đơn. */
  note?: string
  /** CR-035: Serial/IMEI bán ở dòng này (chi nhánh bật quản lý serial + hàng theo dõi serial). */
  serials?: string[]
}
export interface DraftInvoice {
  id: string
  userId: string
  branchId: string
  title: string
  customerId: string | null
  /** null = tự chọn theo QĐ-07. */
  priceBookId: string | null
  lines: DraftLine[]
  discount?: string
  discountIsRatio?: boolean
  /** Thu khác đang áp (loại id → số tiền nhập tay nếu loại nhập tay). */
  surcharges?: { surchargeTypeId: string; amount?: string }[]
  note?: string
  /** Người bán khác thu ngân (S16 — cần quyền sales.seller.change); trống = người đăng nhập. */
  soldBy?: string
  /** KV-002: kênh bán (trống = kênh mặc định của máy chủ). */
  saleChannelId?: string | null
  /** KV-003: giờ bán chọn tay (ISO, cần quyền sales.invoice.change_time); trống = lúc bấm Thanh toán. */
  saleTime?: string | null
  /**
   * Vòng 5 (KV-027): giỏ đang SỬA hóa đơn đã lập (mở từ trang quản lý) — Thanh toán gọi `replace` (hủy bản cũ + lập `.01`).
   * `paid`: tiền khách đã trả ở hóa đơn cũ, chuyển sang hóa đơn mới (chỉ thu thêm / trả lại phần chênh).
   */
  edit?: { id: string; code: string; paid: { method: string; amount: string; fundId?: string }[] }
  /** Gói 5: giỏ mở từ phiếu đặt hàng — thanh toán tự trừ cọc còn lại (máy chủ tính lại khi lập hóa đơn). */
  order?: { id: string; code: string; depositLeft: string }
  /** Idempotency-Key của lần Thanh toán đang chờ (gửi lại khi mạng chập chờn → 1 hóa đơn). */
  payKey?: string
  /** CR-063: giỏ đã in tạm tính (tổng tiền + hàng lúc in) — bỏ giỏ / lập hóa đơn thấp hơn thì báo Chủ cửa hàng. */
  provisional?: { total: string; lines: { code: string; name: string; qty: string }[] }
  updatedAt: string
}
export interface QueuedInvoice {
  /** client_uuid */
  id: string
  /** HDO-<mã máy>-<số> */
  code: string
  deviceSeq: number
  /** Hóa đơn offline gửi lên `POST /sync/offline-invoices` (02-api §8). */
  body: Record<string, unknown>
  createdAt: string
  /** PENDING = chờ gửi; SENT = máy chủ đã nhận; ERROR = máy chủ từ chối (đã vào "Hóa đơn offline lỗi" cho quản lý). */
  status: 'PENDING' | 'SENDING' | 'SENT' | 'ERROR'
  lastError?: string
  userId?: string
  branchId?: string
  /** Bản in (in lại khi chưa đồng bộ — chỉ xem / in lại). */
  print?: Record<string, unknown>
  /** Số trừ tồn đệm (đơn vị cơ bản) cho tới khi máy chủ nhận. */
  stock?: { warehouseId: string; productId: string; qty: string }[]
  /** Khi máy chủ đã nhận. */
  invoiceId?: string
  sentAt?: string
  warnings?: string[]
  attempts?: number
}
export interface MetaRow {
  key: string
  value: string
}

export class PosDb extends Dexie {
  rows!: EntityTable<CatalogRow, 'k'>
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
    // S12: danh mục đệm chung cho mọi bảng đồng bộ (bỏ 3 bảng riêng của S06 — chưa từng có dữ liệu).
    this.version(2).stores({
      products: null,
      prices: null,
      customers: null,
      rows: 'k, entity',
    })
    // S19: gửi theo số thứ tự máy.
    this.version(3).stores({ queue: 'id, &code, status, createdAt, deviceSeq' })
  }
}

export const db = new PosDb()

export async function getMeta(key: string): Promise<string | null> {
  return (await db.meta.get(key))?.value ?? null
}
export async function setMeta(key: string, value: string | null): Promise<void> {
  if (value === null) await db.meta.delete(key)
  else await db.meta.put({ key, value })
}

/** Hóa đơn dở của người + chi nhánh (tạo "Hóa đơn 1" nếu chưa có). */
export async function loadDrafts(userId: string, branchId: string): Promise<DraftInvoice[]> {
  // Giao dịch ghi → 2 lần gọi chồng nhau (React dev chạy effect 2 lần) không tạo 2 "Hóa đơn 1".
  return db.transaction('rw', db.drafts, async () => {
    const list = await db.drafts.where({ userId, branchId }).toArray()
    if (list.length)
      return list
        .map(upgrade)
        .sort(
          (a, b) =>
            Number.parseInt(a.title.replace(/\D/g, '') || '0', 10) -
            Number.parseInt(b.title.replace(/\D/g, '') || '0', 10),
        )
    const first: DraftInvoice = newDraft(userId, branchId, 1)
    await db.drafts.put(first)
    return [first]
  })
}

/** Hóa đơn dở lưu từ S06 (dòng chưa có trường mới) → bổ sung mặc định. */
const upgrade = (d: DraftInvoice): DraftInvoice => ({
  ...d,
  lines: d.lines.map((l) => ({
    ...l,
    unitPrice: l.unitPrice ?? null,
    discount: l.discount || '0',
    discountIsRatio: l.discountIsRatio ?? false,
  })),
})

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

export async function pendingCount(): Promise<number> {
  return db.queue.where('status').anyOf('PENDING', 'SENDING', 'ERROR').count()
}
