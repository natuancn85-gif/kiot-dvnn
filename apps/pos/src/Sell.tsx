/**
 * Màn hình bán hàng online (S12, 04 C1): danh mục đệm trên máy (đồng bộ gia tăng), nhiều tab hóa đơn (giữ khi tải lại),
 * Bán nhanh / Bán thường, quét mã "thêm 1" ↔ nhập SL (F6), khách (F4), bảng giá theo QĐ-07, giảm giá theo quyền, thu khác,
 * thanh toán 1 hoặc nhiều phương thức, gợi ý mệnh giá, tiền thừa, xử lý PRICE_CHANGED, in K80 (Ctrl+P in lại).
 * Gói G1 (đối chiếu KiotViet): tồn trên gợi ý, nút − / + và phím ↑ ↓ Enter Shift+Enter ở ô SL, bảng giá nhỏ (Giá bán),
 * menu ⋮ dòng (ghi chú, chi tiết), + dòng mới cùng hàng, F2 / F7 / F11, nút chọn phương thức, in tạm tính.
 * Mất mạng → tự chuyển Offline (S19): hóa đơn lưu trên máy với mã HDO-<mã máy>-<số>, trừ tồn đệm, tự gửi khi có mạng;
 * tắt chức năng cần máy chủ (trả hàng, mở / kết ca, thu nợ cũ); hóa đơn chưa gửi chỉ xem / in lại; chờ gửi > 24 giờ → nhắc đỏ.
 */
import { ScanBarcode } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, type MeDto, type OrderDetailDto } from '@kiot/api-client'
import { GENERAL_PRICE_BOOK, pickPriceBook, toD } from '@kiot/domain-core'
import {
  Button,
  ConfirmDialog,
  Modal,
  MoneyInput,
  PercentInput,
  QtyInput,
  type InvoicePrintInput,
  errorText,
  formatDateTime,
  formatMoney,
  formatQty,
  useHotkeys,
  cashDrawerSupported,
  openCashDrawer,
  useToast,
} from '@kiot/ui'
import { api } from './api'
import { flushPosEvents, posEvent } from './pos-events'
import {
  type CartView,
  type PaymentInput,
  carriedPayments,
  invoiceBody,
  priceCart,
  suggestCash,
} from './cart'
import { Catalog, type PosCustomer, type PosProduct } from './catalog'
import { clockStamp, serverNow } from './clock'
import { CustomerDialog } from './CustomerDialog'
import {
  type DraftInvoice,
  type DraftLine,
  db,
  getMeta,
  loadDrafts,
  newDraft,
  type QueuedInvoice,
  setMeta,
} from './db'
import { UNSENT_REMIND_MS, enqueue, nextSeq, offlineCode, releaseSeq, useOfflineQueue } from './offline'
import { useOnline } from './online'
import { METHOD_LABEL, PayDialog, fundTypeOf } from './PayDialog'
import {
  type PaperChoice,
  paperSetting,
  printInvoiceDoc,
  printProvisionalDoc,
  setPaperSetting,
} from './print'
import { LineMenu, LinePriceBox, ProductDetailDialog } from './CartLine'
import { CloseShiftDialog, OpenShiftDialog, type ShiftDto, useShift } from './ShiftPanel'
import { ProductBox } from './ProductBox'
import { OfflineQueueDialog } from './OfflineQueueDialog'
import { OwnerAlerts } from './OwnerAlerts'
import { ReturnScreen } from './ReturnScreen'
import { PickOrderDialog, SaveOrderDialog } from './OrderDialogs'
import {
  EndOfDayDialog,
  ImportCartDialog,
  type ImportLine,
  PosMenu,
  ReceiptDialog,
  SHORTCUTS,
  ShortcutsDialog,
} from './PosMenu'
import { NewProductDialog } from './NewProductDialog'
import { ProductGrid } from './ProductGrid'
import { SerialBox } from './SerialBox'
import { takeOpenRequest } from './open-request'
import { catalogMark, syncCatalog } from './sync'

interface InvoiceDetail {
  id: string
  code: string
  txnTime: string
  customer: { code: string; name: string; phone: string | null } | null
  cashierName: string | null
  soldByName: string | null
  taxMode: string
  totals: {
    totalGoods: string
    lineDiscountTotal: string
    discount: string
    surchargeTotal: string
    cashRounding: string
    total: string
    paid: string
    debt: string
    customerGiven: string | null
    change: string
    vatTotal: string
  }
  lines: {
    productName: string
    unitName: string
    qty: string
    unitPrice: string
    lineDiscount: string
    grossAmount: string
  }[]
  payments: { method: string; amount: string }[]
}
/** Vòng 5: chi tiết hóa đơn để mở thành giỏ (sửa / sao chép). */
interface OpenableInvoice {
  id: string
  code: string
  status: string
  customer: { id: string } | null
  priceBookId: string | null
  soldBy: string
  saleChannelId: string | null
  orderId: string | null
  promotionId: string | null
  discountRatio: string | null
  note: string | null
  returns: { status: string }[]
  totals: { discount: string }
  lines: {
    productId: string
    qty: string
    basePrice: string
    unitPrice: string
    lineDiscount: string
    lineDiscountRatio: string | null
    note: string | null
    promotionId: string | null
  }[]
  payments: { method: string; amount: string; fundId: string | null }[]
}
/** Phương thức của hóa đơn cũ chuyển được sang hóa đơn sửa (qua quỹ, không cần mã / số điểm). */
const EDIT_CARRY = new Set(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
interface PriceChanged {
  oldPayable: string
  newPayable: string
  lines: { name: string; oldPrice: string; newPrice: string }[]
}

const LS = (k: string) => `kiot.pos.${k}`
/** ISO → giá trị ô datetime-local (giờ máy). */
const toLocalInput = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const lsGet = (k: string, d: string) => {
  try {
    return localStorage.getItem(LS(k)) ?? d
  } catch {
    return d
  }
}
const lsSet = (k: string, v: string) => {
  try {
    localStorage.setItem(LS(k), v)
  } catch {
    /* bỏ qua */
  }
}

export function Sell({
  me,
  onLogout,
  onSwitchBranch,
  switching = false,
}: {
  me: MeDto
  onLogout: () => void
  /** Đổi chi nhánh tại chỗ (KV01) — lỗi (vd. còn hóa đơn offline chưa gửi) ném ra để báo. */
  onSwitchBranch?: (branchId: string) => Promise<void>
  switching?: boolean
}) {
  const toast = useToast()
  const online = useOnline()
  const branchId = me.branchId!
  const perms = useMemo(() => new Set(me.permissions), [me.permissions])
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  /** CR-035: chi nhánh bật quản lý Serial/IMEI (thiết lập theo chi nhánh, đồng bộ xuống máy bán). */
  const serialOn = catalog?.setting<boolean>('serial_tracking_enabled') === true
  // CR-057: không có quyền "Giảm giá hóa đơn" và mức giảm tối đa = 0 → ẩn ô giảm giá (máy chủ cũng chặn).
  const canDiscountPerm =
    perms.has('sales.discount.limit') || (catalog?.setting<number>('max_discount_ratio') ?? 0) > 0
  const [syncing, setSyncing] = useState(false)
  const [syncErr, setSyncErr] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<DraftInvoice[]>([])
  const [active, setActive] = useState('')
  const [wh, setWh] = useState('')
  const [queueOpen, setQueueOpen] = useState(false)
  const [scanAdd1, setScanAdd1] = useState(lsGet('scanAdd1', '1') === '1')
  const [mode, setMode] = useState<'QUICK' | 'NORMAL'>(
    lsGet('mode', 'QUICK') === 'NORMAL' ? 'NORMAL' : 'QUICK',
  )
  const [autoPrint, setAutoPrint] = useState(lsGet('autoPrint', '1') === '1')
  // Mở ngăn kéo tiền khi thu tiền mặt (máy in nối cổng USB-Serial, Chrome / Edge — S16).
  const [drawer, setDrawer] = useState(lsGet('drawer', '0') === '1')
  const [pinned, setPinned] = useState<string[]>(() => JSON.parse(lsGet('pinned', '[]')) as string[])
  const [lastBook, setLastBook] = useState<string | null>(null)
  const [custOpen, setCustOpen] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  // Thanh toán theo tab: paid = "Khách thanh toán" tiền mặt ('' = đúng số cần trả); multi = nhiều phương thức.
  const [paid, setPaid] = useState<Record<string, string>>({})
  const [multi, setMulti] = useState<Record<string, PaymentInput[]>>({})
  // Phương thức 1 chạm (KV-013): Tiền mặt / Chuyển khoản / Thẻ / Ví + tài khoản nhận; trống = tiền mặt.
  const [quick, setQuick] = useState<Record<string, { method: PaymentInput['method']; fundId?: string }>>({})
  const [detailOf, setDetailOf] = useState<PosProduct | null>(null)
  const [collect, setCollect] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [changed, setChanged] = useState<(PriceChanged & { retry: (payable: string) => void }) | null>(null)
  const [lastInvoice, setLastInvoice] = useState<string | null>(lsGet('lastInvoice', '') || null)
  const [now, setNow] = useState(serverNow())
  const payInput = useRef<HTMLDivElement>(null)
  // ───────────── Ca (S16), người bán khác, khổ in ─────────────
  const shiftState = useShift(perms.has('sales.invoice.create'))
  const shift = shiftState.cur?.shift ?? null
  const [openShift, setOpenShift] = useState(false)
  const [closing, setClosing] = useState<ShiftDto | null>(null)
  const needShift = !!shiftState.cur?.required && !shift
  // KV-001: hộp thoại của menu ☰.
  // CR-045: đóng tab còn hàng → hỏi lại (bấm nhầm ✕ không mất giỏ).
  const [askClose, setAskClose] = useState<{ id: string; title: string; n: number } | null>(null)
  const [menuDlg, setMenuDlg] = useState<'' | 'eod' | 'receipt' | 'import' | 'keys' | 'order' | 'orders'>('')
  // KV-006: thêm hàng mới ngay trên màn hình bán (tên gõ ở ô tìm).
  const [newProduct, setNewProduct] = useState<string | null>(null)
  // KV-002: kênh bán (lưu đệm để bán offline vẫn chọn được).
  const [channels, setChannels] = useState<{ id: string; name: string; isDefault: boolean }[]>(
    () => JSON.parse(lsGet('channels', '[]')) as { id: string; name: string; isDefault: boolean }[],
  )
  useEffect(() => {
    if (!online) return
    api
      .get<{ id: string; name: string; isDefault: boolean }[]>('/api/v1/sales/sale-channels')
      .then((r) => {
        setChannels(r)
        lsSet('channels', JSON.stringify(r))
      })
      .catch(() => undefined)
  }, [online, branchId])
  // CR-050: "Bán hàng · Xem tồn kho" — không có quyền thì ẩn số tồn trên màn hình bán.
  const canSeeStock = me.user.isOwner || perms.has('sales.stock.view')
  const canChangeTime = perms.has('sales.invoice.change_time')
  const [sellers, setSellers] = useState<{ id: string; name: string }[]>([])
  const canChangeSeller = perms.has('sales.seller.change')
  useEffect(() => {
    if (canChangeSeller)
      void api
        .get<{ id: string; name: string }[]>('/api/v1/sales/sellers')
        .then(setSellers)
        .catch(() => {})
  }, [canChangeSeller, branchId])
  const [paper, setPaper] = useState<PaperChoice>(paperSetting())

  // ───────────── Danh mục đệm ─────────────
  /**
   * Khách vừa thêm / sửa ở máy này (F4). Lần đồng bộ đang chạy có thể đã lấy dữ liệu TRƯỚC khi thêm khách → danh mục tải lại
   * chưa có khách đó → giỏ hiện "Khách lẻ" tới lần đồng bộ sau. Giữ bản trên máy cho tới khi danh mục có khách.
   */
  const localCustomers = useRef(new Map<string, PosCustomer>())
  const reload = useCallback(async () => {
    const c = await Catalog.load(branchId)
    for (const [id, pc] of localCustomers.current) {
      if (c.customers.has(id)) localCustomers.current.delete(id)
      else c.customers.set(id, pc)
    }
    setCatalog(c)
  }, [branchId])
  const sync = useCallback(async () => {
    setSyncing(true)
    try {
      const r = await syncCatalog(branchId)
      setSyncErr(null)
      if (r.changed || !catalog) await reload()
    } catch (e) {
      setSyncErr(errorText(e))
      if (!catalog) await reload()
    } finally {
      setSyncing(false)
    }
  }, [branchId, catalog, reload])
  useEffect(() => {
    void (async () => {
      // Đã có đệm → mở bán ngay rồi đồng bộ phần thay đổi; máy mới → chờ tải lần đầu xong mới cho bán.
      if (await catalogMark()) await reload()
      await sync()
    })()
  }, [branchId])
  useEffect(() => {
    if (!online) return
    const t = setInterval(() => void sync(), 60_000)
    return () => clearInterval(t)
  }, [online, sync])
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 30_000)
    return () => clearInterval(t)
  }, [])
  // ───────────── Hàng đợi hóa đơn offline (S19) ─────────────
  const queue = useOfflineQueue(online, (r) => {
    if (r.sent) toast.success(`Đã gửi ${r.sent} hóa đơn offline lên máy chủ`)
    if (r.failed) toast.error(`${r.failed} hóa đơn offline bị máy chủ từ chối — đã báo quản lý`)
    void sync()
  })
  const unsentTooLong =
    !!queue.oldestPendingAt && now.getTime() - new Date(queue.oldestPendingAt).getTime() > UNSENT_REMIND_MS
  useEffect(() => {
    void getMeta(`lastBook:${me.user.id}`).then(setLastBook)
    void loadDrafts(me.user.id, branchId).then((d) => {
      setDrafts(d)
      setActive(d[0]!.id)
    })
  }, [me.user.id, branchId])
  useEffect(() => {
    if (catalog && !catalog.warehouses.some((w) => w.id === wh))
      setWh(
        lsGet(`wh:${branchId}`, '') && catalog.warehouses.some((w) => w.id === lsGet(`wh:${branchId}`, ''))
          ? lsGet(`wh:${branchId}`, '')
          : (catalog.warehouses[0]?.id ?? ''),
      )
  }, [catalog, wh, branchId])

  // ───────────── Hóa đơn dở (tab) ─────────────
  const draft = drafts.find((d) => d.id === active)
  // CR-063: có mạng lại → gửi các việc in tạm tính còn chờ.
  useEffect(() => {
    if (online) void flushPosEvents()
  }, [online])
  const save = useCallback((d: DraftInvoice) => {
    const next = { ...d, updatedAt: new Date().toISOString() }
    setDrafts((x) => x.map((y) => (y.id === d.id ? next : y)))
    void db.drafts.put(next)
  }, [])
  const addTab = useCallback(async () => {
    const n = drafts.length
      ? Math.max(...drafts.map((d) => Number.parseInt(d.title.replace(/\D/g, '') || '0', 10))) + 1
      : 1
    const d = newDraft(me.user.id, branchId, n)
    // Chuyển sang tab mới NGAY rồi mới ghi đĩa: bấm F1 xong quét liền thì hàng phải vào tab mới,
    // không rơi vào hóa đơn đang mở trước đó (thử 10 tài khoản 03/12 — e2e pos: gạo vào nhầm tab 1).
    setDrafts((x) => [...x, d])
    setActive(d.id)
    await db.drafts.put(d)
  }, [drafts, me.user.id, branchId])
  /** Gói 5: mở phiếu đặt thành giỏ mới — hàng còn lại chưa giao, giá / giảm giá đã chốt trên phiếu đặt. */
  const openOrder = useCallback(
    async (o: OrderDetailDto) => {
      const exist = drafts.find((d) => d.order?.id === o.id)
      if (exist) {
        setActive(exist.id)
        setMenuDlg('')
        return
      }
      const lines = o.lines
        .filter((l) => !l.promotionId)
        .map((l) => ({ l, left: toD(l.qty).minus(l.deliveredQty) }))
        .filter((x) => x.left.gt(0))
        .map(({ l, left }) => ({
          lineId: crypto.randomUUID(),
          productId: l.productId,
          qty: left.toString(),
          unitPrice: l.unitPrice,
          orderPrice: l.unitPrice,
          discount:
            l.lineDiscountRatio !== null ? l.lineDiscountRatio : toD(l.qty).eq(left) ? l.lineDiscount : '0',
          discountIsRatio: l.lineDiscountRatio !== null,
          ...(l.note ? { note: l.note } : {}),
        }))
      if (!lines.length) return toast.error(`Phiếu đặt ${o.code} đã giao đủ hàng`)
      const d: DraftInvoice = {
        ...newDraft(me.user.id, branchId, 0),
        title: o.code,
        customerId: o.customerId,
        priceBookId: o.priceBookId,
        lines,
        ...(toD(o.discount).gt(0) && !o.invoices.some((x) => x.status !== 'CANCELLED')
          ? o.discountRatio
            ? { discount: o.discountRatio, discountIsRatio: true }
            : { discount: o.discount, discountIsRatio: false }
          : {}),
        ...(o.note ? { note: o.note } : {}),
        order: { id: o.id, code: o.code, depositLeft: toD(o.deposit).minus(o.depositUsed).toString() },
      }
      setDrafts((x) => [...x, d])
      setActive(d.id)
      await db.drafts.put(d)
      setMenuDlg('')
    },
    [drafts, me.user.id, branchId],
  )
  /**
   * Vòng 5 (KV-027): trang quản lý bấm "Sửa hóa đơn" / "Sao chép" → mở hóa đơn đó thành giỏ.
   * Sao chép: giá theo bảng giá hiện tại (như `POST /invoices/:id/copy`). Sửa: giữ giá sửa tay, khách / người bán / kênh / ghi chú,
   * tiền khách đã trả chuyển sang hóa đơn mới (chỉ thu thêm / trả lại phần chênh); Thanh toán gọi `replace` → mã `.01`.
   */
  const openInvoice = useCallback(
    async (req: { kind: 'edit' | 'copy'; id: string }) => {
      const exist = req.kind === 'edit' ? drafts.find((d) => d.edit?.id === req.id) : undefined
      if (exist) return setActive(exist.id)
      let x: OpenableInvoice
      try {
        x = await api.get<OpenableInvoice>(`/api/v1/sales/invoices/${req.id}`)
      } catch (e) {
        return toast.error(errorText(e))
      }
      if (req.kind === 'edit') {
        if (x.status !== 'COMPLETED') return toast.error(`Hóa đơn ${x.code} đã hủy — không sửa được`)
        if (x.orderId)
          return toast.error(`Hóa đơn ${x.code} lập từ phiếu đặt hàng — hủy rồi lập lại từ phiếu đặt`)
        if (x.returns.some((r) => r.status !== 'CANCELLED'))
          return toast.error(`Hóa đơn ${x.code} đã có phiếu trả hàng — hủy phiếu trả trước khi sửa`)
        if (x.payments.some((p) => !EDIT_CARRY.has(p.method)))
          return toast.error(`Hóa đơn ${x.code} trả bằng voucher / điểm / cọc — hủy rồi lập lại`)
      }
      const lines: DraftLine[] = x.lines
        .filter((l) => !l.promotionId)
        .map((l) => ({
          lineId: crypto.randomUUID(),
          productId: l.productId,
          qty: l.qty,
          // Giá sửa tay (khác giá bảng giá lúc bán) chỉ giữ khi sửa hóa đơn; sao chép lấy giá hiện tại.
          unitPrice: req.kind === 'edit' && !toD(l.unitPrice).eq(l.basePrice) ? l.unitPrice : null,
          discount: l.lineDiscountRatio ?? (toD(l.lineDiscount).gt(0) ? l.lineDiscount : '0'),
          discountIsRatio: l.lineDiscountRatio !== null,
          ...(l.note ? { note: l.note } : {}),
        }))
      if (!lines.length) return toast.error(`Hóa đơn ${x.code} không có hàng để mở`)
      const docDiscount = x.discountRatio ?? (toD(x.totals.discount).gt(0) ? x.totals.discount : null)
      const d: DraftInvoice = {
        ...newDraft(me.user.id, branchId, 0),
        title: req.kind === 'edit' ? `Sửa ${x.code}` : `Chép ${x.code}`,
        customerId: x.customer?.id ?? null,
        priceBookId: x.priceBookId,
        lines,
        ...(docDiscount !== null && !x.promotionId
          ? { discount: docDiscount, discountIsRatio: x.discountRatio !== null }
          : {}),
        ...(x.note ? { note: x.note } : {}),
        ...(x.saleChannelId ? { saleChannelId: x.saleChannelId } : {}),
        ...(req.kind === 'edit'
          ? {
              ...(x.soldBy !== me.user.id ? { soldBy: x.soldBy } : {}),
              edit: {
                id: x.id,
                code: x.code,
                paid: x.payments
                  .filter((p) => toD(p.amount).gt(0))
                  .map((p) => ({
                    method: p.method,
                    amount: p.amount,
                    ...(p.fundId ? { fundId: p.fundId } : {}),
                  })),
              },
            }
          : {}),
      }
      setDrafts((z) => [...z, d])
      setActive(d.id)
      await db.drafts.put(d)
      toast.show(
        req.kind === 'edit'
          ? `Đang sửa ${x.code} — sửa hàng / tiền rồi bấm Thanh toán để lưu thành mã mới`
          : `Đã chép ${x.code} sang giỏ mới (giá theo bảng giá hiện tại)`,
      )
    },
    [drafts, me.user.id, branchId, toast],
  )
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !catalog || !online) return
    opened.current = true
    const req = takeOpenRequest()
    if (req) void openInvoice(req)
  }, [catalog, online, openInvoice])
  const closeTab = useCallback(
    async (id: string) => {
      await db.drafts.delete(id)
      const rest = drafts.filter((d) => d.id !== id)
      if (!rest.length) {
        const d = newDraft(me.user.id, branchId, 1)
        await db.drafts.put(d)
        rest.push(d)
      }
      setDrafts(rest)
      if (active === id) setActive(rest[0]!.id)
    },
    [drafts, active, me.user.id, branchId],
  )

  // ───────────── Tính tiền (domain-core, cùng quy tắc máy chủ) ─────────────
  // Danh mục vừa tải lại có thể được thay đúng lúc hộp F4 đang lưu khách (hộp ghi khách vào danh mục cũ) → tra thêm bản giữ trên máy.
  const customer: PosCustomer | undefined = draft?.customerId
    ? (catalog?.customers.get(draft.customerId) ?? localCustomers.current.get(draft.customerId))
    : undefined
  const bookId = useMemo(() => {
    if (!catalog || !draft) return GENERAL_PRICE_BOOK
    // CR-047: không có quyền đổi bảng giá → chỉ bảng giá tự chọn (máy chủ cũng chỉ nhận bảng này), bỏ qua lựa chọn cũ —
    // trừ hóa đơn từ phiếu đặt / sửa hóa đơn (giữ bảng giá của phiếu gốc, máy chủ cho phép).
    const canBook = me.user.isOwner || perms.has('sales.price_book.change') || !!draft.order || !!draft.edit
    return pickPriceBook(
      {
        manualId: canBook ? draft.priceBookId : null,
        lastUsedId: canBook ? lastBook : null,
        branchId,
        userId: me.user.id,
        customerGroupIds: customer?.groupIds ?? [],
        at: now,
      },
      catalog.priceBooks,
    )
  }, [catalog, draft, lastBook, branchId, me.user.id, me.user.isOwner, perms, customer, now])
  const multiRows = draft ? multi[draft.id] : undefined
  const quickPay = (draft && quick[draft.id]) || { method: 'CASH' as const }
  const cashPayment = multiRows
    ? multiRows.some((r) => r.method === 'CASH' && toD(r.amount || '0').gt(0))
    : quickPay.method === 'CASH'
  const view = useMemo(
    () =>
      catalog && draft
        ? priceCart(draft, { catalog, bookId, warehouseId: wh, cashPayment, permissions: perms })
        : null,
    [catalog, draft, bookId, wh, cashPayment, perms],
  )
  const payable = view?.quote.payable.toString() ?? '0'
  // Thu nợ cũ cần số nợ trên máy chủ → tắt khi offline.
  const collectDebt =
    online && draft && customer && collect[draft.id] && toD(customer.debt).gt(0) ? customer.debt : '0'
  // Gói 5 (QĐ-06): giỏ từ phiếu đặt → cọc còn lại trừ vào số khách phải đưa (máy chủ trừ lại đúng số khi lập hóa đơn).
  const depositApplied =
    draft?.order && toD(draft.order.depositLeft).gt(0)
      ? toD(draft.order.depositLeft).lt(payable)
        ? toD(draft.order.depositLeft)
        : toD(payable)
      : toD(0)
  // Vòng 5 (KV-027): sửa hóa đơn — tiền khách đã trả ở bản cũ chuyển sang (tối đa bằng số phải trả); dư → trả lại khách.
  const editPaid = (draft?.edit?.paid ?? []).reduce((s, p) => s.plus(p.amount), toD(0))
  const prepaid = editPaid.gt(toD(payable).minus(depositApplied))
    ? toD(payable).minus(depositApplied)
    : editPaid
  const editRefund = editPaid.minus(prepaid)
  const need = toD(payable).plus(collectDebt).minus(depositApplied).minus(prepaid).toString()
  const payments: PaymentInput[] = useMemo(() => {
    if (!draft) return []
    if (multiRows) return multiRows
    const v = paid[draft.id]
    return [
      {
        method: quickPay.method,
        amount: v === undefined || v === '' ? need : v,
        ...(quickPay.method !== 'CASH' && quickPay.fundId ? { fundId: quickPay.fundId } : {}),
      },
    ]
  }, [draft, multiRows, paid, need, quickPay.method, quickPay.fundId])
  const cashGiven = payments
    .filter((p) => p.method === 'CASH')
    .reduce((t, p) => t.plus(toD(p.amount || '0')), toD(0))
  const received = payments.reduce((t, p) => t.plus(toD(p.amount || '0')), toD(0))
  const over = received.minus(need)
  const change = over.gt(0) ? (over.lt(cashGiven) ? over : cashGiven) : toD(0)
  const shortfall = over.lt(0) ? over.neg() : toD(0)

  const priceOf = useCallback(
    (p: PosProduct) => (catalog ? (catalog.price(p.id, bookId) ?? p.basePrice) : p.basePrice),
    [catalog, bookId],
  )

  // ───────────── Thêm hàng ─────────────
  const focusSearch = () => document.querySelector<HTMLInputElement>('#p-search input')?.focus()
  const importLines = (ls: ImportLine[]) => {
    if (!draft) return
    const lines: DraftLine[] = ls.map((l) => ({
      lineId: crypto.randomUUID(),
      productId: l.product.id,
      qty: l.qty,
      unitPrice: l.unitPrice,
      discount: '0',
      discountIsRatio: false,
    }))
    save({ ...draft, lines: [...draft.lines, ...lines] })
    toast.success(`Đã thêm ${lines.length} dòng vào ${draft.title}`)
  }
  const addProduct = (p: PosProduct) => {
    if (!draft) return
    // Đang gửi hóa đơn: giỏ này sắp đóng — thêm vào sẽ mất hàng vừa quét.
    if (busy) return toast.show('Đang lập hóa đơn trước — quét lại sau khi xong')
    const same = draft.lines.find(
      (l) => l.productId === p.id && l.unitPrice === null && !toD(l.discount || '0').gt(0) && !l.salePrice,
    )
    let lineId: string
    if (same && scanAdd1) {
      lineId = same.lineId
      save({
        ...draft,
        lines: draft.lines.map((l) =>
          l === same
            ? {
                ...l,
                qty: toD(l.qty || '0')
                  .plus(1)
                  .toString(),
              }
            : l,
        ),
      })
    } else if (same) {
      lineId = same.lineId
    } else {
      lineId = crypto.randomUUID()
      const line: DraftLine = {
        lineId,
        productId: p.id,
        qty: '1',
        unitPrice: null,
        discount: '0',
        discountIsRatio: false,
      }
      save({ ...draft, lines: [...draft.lines, line] })
    }
    if (!scanAdd1)
      setTimeout(() => {
        const el = document.querySelector<HTMLInputElement>(`[data-qty="${lineId}"]`)
        el?.focus()
        el?.select()
      }, 0)
  }
  const setLine = (lineId: string, p: Partial<DraftLine>) =>
    draft && save({ ...draft, lines: draft.lines.map((l) => (l.lineId === lineId ? { ...l, ...p } : l)) })
  const removeLine = (lineId: string) => {
    if (!draft) return
    const lines = draft.lines.filter((l) => l.lineId !== lineId)
    // CR-063: đã in tạm tính rồi xóa hết hàng trong giỏ = bỏ giỏ hàng.
    if (!lines.length && draft.provisional) {
      posEvent({ kind: 'CART_DISCARDED', total: draft.provisional.total, lines: draft.provisional.lines })
      save({ ...draft, lines, provisional: undefined })
    } else save({ ...draft, lines })
  }
  /** CR-063: đóng giỏ hàng đã in tạm tính mà không lập hóa đơn → báo Chủ cửa hàng. */
  const discardTab = async (id: string) => {
    const d = drafts.find((x) => x.id === id)
    if (d?.provisional && d.lines.length)
      posEvent({ kind: 'CART_DISCARDED', total: d.provisional.total, lines: d.provisional.lines })
    await closeTab(id)
  }
  /** CR-063: hóa đơn lập ra thấp hơn phiếu tạm tính đã in. */
  const paidAfterProvisional = (d: DraftInvoice, code: string, payableNow: string) => {
    if (d.provisional && toD(payableNow).lt(d.provisional.total))
      posEvent({
        kind: 'PAID_LESS',
        total: d.provisional.total,
        finalTotal: payableNow,
        invoiceCode: code,
        lines: d.provisional.lines,
      })
  }
  const focusQty = (lineId: string | undefined) =>
    lineId &&
    setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-qty="${lineId}"]`)
      el?.focus()
      el?.select()
    }, 0)
  /** Nút − / + và phím ↑ ↓ (KV-007): ±1, không xuống ≤ 0 (bỏ dòng bằng ✕). */
  const stepQty = (l: DraftLine, d: 1 | -1) => {
    const next = toD(l.qty || '0').plus(d)
    if (!next.gt(0)) return
    setLine(l.lineId, { qty: next.toString() })
  }
  /** Nút + trên dòng (KV-010): thêm dòng riêng cùng hàng ngay dưới (bán giá / ghi chú khác). */
  const addLineAfter = (l: DraftLine) => {
    if (!draft) return
    const line: DraftLine = {
      lineId: crypto.randomUUID(),
      productId: l.productId,
      qty: '1',
      unitPrice: null,
      discount: '0',
      discountIsRatio: false,
    }
    const i = draft.lines.findIndex((x) => x.lineId === l.lineId)
    save({ ...draft, lines: [...draft.lines.slice(0, i + 1), line, ...draft.lines.slice(i + 1)] })
    focusQty(line.lineId)
  }

  // ───────────── Bảng giá vừa dùng (QĐ-07) ─────────────
  const chooseBook = (id: string) => {
    if (!draft) return
    save({ ...draft, priceBookId: id })
    setLastBook(id)
    void setMeta(`lastBook:${me.user.id}`, id)
    if (me.deviceId)
      void api
        .put('/api/v1/catalog/user-device-prefs', { deviceId: me.deviceId, lastPriceBookId: id })
        .catch(() => {})
  }

  // ───────────── Thu khác tự áp ─────────────
  useEffect(() => {
    if (!catalog || !draft || draft.surcharges !== undefined) return
    if (!catalog.setting<boolean>('surcharge_enabled')) return
    const auto = catalog.surchargeTypes.filter((s) => s.autoApply)
    if (auto.length) save({ ...draft, surcharges: auto.map((s) => ({ surchargeTypeId: s.id })) })
  }, [catalog, draft, save])

  // ───────────── In ─────────────
  const shop = {
    branchName: catalog?.branch.name ?? '',
    address: catalog?.branch.address ?? null,
    phone: catalog?.branch.phone ?? null,
  }
  const printInvoice = useCallback(
    async (id: string, reprint = false) => {
      // Hóa đơn offline chưa gửi (hoặc đang mất mạng) → in từ bản lưu trên máy.
      const local = await db.queue.get(id)
      if (local?.print && (local.status !== 'SENT' || !online)) {
        await printInvoiceDoc(shop, local.print as unknown as InvoicePrintInput, reprint)
        return
      }
      const d = await api.get<InvoiceDetail>(`/api/v1/sales/invoices/${local?.invoiceId ?? id}`)
      await printInvoiceDoc(shop, { ...d, cashierName: d.cashierName ?? me.user.displayName }, reprint)
    },
    [catalog, me.user.displayName, online],
  )

  // ───────────── Thanh toán ─────────────
  const pay = async (expected?: string) => {
    if (!draft || !view || !catalog || busy) return
    if (!draft.lines.length) return toast.error('Giỏ hàng trống')
    if (view.errors.length) return toast.error(view.errors[0]!)
    if (!wh) return toast.error('Chưa chọn kho bán')
    if (!online) return payOffline()
    if (needShift) {
      setOpenShift(true)
      return toast.error('Chưa mở ca — nhập tiền đầu ca để bắt đầu bán')
    }
    if (!customer && shortfall.gt(0))
      return toast.error('Khách lẻ không được ghi nợ — thu đủ tiền hoặc chọn / thêm khách (F4)')
    const missingFund = payments.some(
      (p) =>
        p.method !== 'CASH' &&
        p.method !== 'VOUCHER' &&
        p.method !== 'POINTS' &&
        toD(p.amount || '0').gt(0) &&
        !p.fundId,
    )
    if (missingFund) return toast.error('Chọn tài khoản nhận cho chuyển khoản / thẻ / ví')
    const key = draft.payKey ?? crypto.randomUUID()
    if (!draft.payKey) save({ ...draft, payKey: key })
    const body = invoiceBody(draft, view, {
      warehouseId: wh,
      payments: payments.map((p) =>
        // Đã xác nhận giá mới (PRICE_CHANGED) mà khách thanh toán đang để mặc định → theo số mới.
        expected && !multiRows && (paid[draft.id] ?? '') === ''
          ? { ...p, amount: toD(expected).plus(collectDebt).minus(depositApplied).minus(prepaid).toString() }
          : p,
      ),
      collectOldDebt: collectDebt,
      ...(customer ? { overpayHandling: 'CREDIT' as const } : {}),
      ...(draft.soldBy && draft.soldBy !== me.user.id ? { soldBy: draft.soldBy } : {}),
    })
    if (expected) body.expectedTotal = expected
    if (draft.edit) body.payments = [...carriedPayments(draft.edit.paid, prepaid), ...body.payments]
    const sendBody =
      draft.saleTime && canChangeTime && !draft.edit ? { ...body, saleTime: draft.saleTime } : body
    setBusy(true)
    try {
      const r = await api.command<{ docId: string; code: string; warnings: { message: string }[] }>(
        draft.edit ? `/api/v1/sales/invoices/${draft.edit.id}/replace` : '/api/v1/sales/invoices',
        sendBody,
        key,
      )
      toast.success(draft.edit ? `Đã sửa ${draft.edit.code} → ${r.code}` : `Đã lập hóa đơn ${r.code}`)
      for (const w of r.warnings ?? []) toast.show(w.message)
      setLastInvoice(r.docId)
      lsSet('lastInvoice', r.docId)
      paidAfterProvisional(draft, r.code, expected ?? view.quote.payable.toString())
      resetPay(draft.id)
      await closeTab(draft.id)
      if (autoPrint) void printInvoice(r.docId).catch(() => toast.error('In lỗi — bấm Ctrl+P để in lại'))
      if (drawer && cashGiven.gt(0))
        void openCashDrawer().catch(() => toast.error('Không mở được ngăn kéo tiền — kiểm tra cáp máy in'))
      void sync()
      focusSearch()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PRICE_CHANGED') {
        const q = (e.details?.quote ?? {}) as {
          payable?: string
          lines?: { productId: string; name: string; unitPrice: string }[]
        }
        setChanged({
          oldPayable: view.quote.payable.toString(),
          newPayable: q.payable ?? '0',
          lines: (q.lines ?? []).flatMap((l, i) => {
            const mine = view.lines[i]
            return mine && !toD(mine.unitPrice).eq(l.unitPrice)
              ? [{ name: l.name, oldPrice: mine.unitPrice, newPrice: l.unitPrice }]
              : []
          }),
          retry: (np) => void pay(np),
        })
        void sync()
      } else if (e instanceof ApiError && e.code === 'SHIFT_NOT_OPEN') {
        save({ ...draft, payKey: undefined })
        void shiftState.refresh()
        setOpenShift(true)
        toast.error(errorText(e))
      } else if (e instanceof ApiError && e.code === 'NETWORK_ERROR') {
        toast.error('Mất kết nối khi đang gửi — bấm Thanh toán lại (không bị lập trùng)')
      } else {
        // Lỗi nghiệp vụ: lần sau là lệnh mới (nội dung có thể đổi).
        save({ ...draft, payKey: undefined })
        toast.error(errorText(e))
      }
    } finally {
      setBusy(false)
    }
  }

  /** Bản in từ giỏ hàng trên máy (hóa đơn offline + phiếu tạm tính KV-015). */
  const printInput = (d: DraftInvoice, v: CartView, code: string): InvoicePrintInput => ({
    code,
    txnTime: new Date().toISOString(),
    note: d.note ?? null,
    taxMode: v.taxMode,
    customer: customer ? { code: customer.code, name: customer.name, phone: customer.phone } : null,
    cashierName: me.user.displayName,
    soldByName: sellers.find((s) => s.id === d.soldBy)?.name ?? null,
    totals: {
      totalGoods: v.quote.totalGoods.toString(),
      lineDiscountTotal: v.quote.lineDiscountTotal.toString(),
      discount: v.quote.docDiscount.toString(),
      surchargeTotal: v.quote.surchargeTotal.toString(),
      cashRounding: v.quote.cashRoundingDiff.toString(),
      vatTotal: v.quote.vatTotal.toString(),
      total: v.quote.payable.toString(),
      paid: received.minus(change).toString(),
      debt: shortfall.toString(),
      customerGiven: cashGiven.gt(0) ? cashGiven.toString() : null,
      change: change.toString(),
    },
    lines: [...v.lines, ...v.gifts].map((l, i) => ({
      productCode: l.product?.code ?? '',
      productName: l.product?.name ?? '',
      unitName: l.product?.unitName ?? '',
      qty: l.line.qty,
      unitPrice: l.unitPrice,
      lineDiscount: v.quote.lines[i]!.lineDiscount.toString(),
      grossAmount: l.grossAmount,
      note: l.line.note?.trim() || null,
    })),
    payments: payments
      .filter((p) => toD(p.amount || '0').gt(0))
      .map((p) => ({ method: p.method, amount: p.amount })),
  })
  /** In tạm tính (KV-015): cho khách xem trước khi trả tiền — chưa lập hóa đơn. */
  const printProvisional = () => {
    if (!draft || !view || !draft.lines.length) return toast.show('Giỏ hàng trống')
    const lines = [...view.lines, ...view.gifts].slice(0, 200).map((l) => ({
      code: l.product?.code ?? '',
      name: (l.product?.name ?? '').slice(0, 300),
      qty: l.line.qty || '0',
    }))
    const total = view.quote.payable.toString()
    // Giữ số lớn nhất đã in: in 500 rồi bớt hàng, in lại 300 → vẫn so với 500.
    if (!draft.provisional || toD(total).gt(draft.provisional.total))
      save({ ...draft, provisional: { total, lines } })
    posEvent({ kind: 'PROVISIONAL_PRINT', total, lines })
    void printProvisionalDoc(shop, printInput(draft, view, draft.title)).catch((e) =>
      toast.error(errorText(e)),
    )
  }
  const resetPay = (id: string) => {
    setPaid((x) => ({ ...x, [id]: '' }))
    setMulti((x) => {
      const n = { ...x }
      delete n[id]
      return n
    })
    setQuick((x) => {
      const n = { ...x }
      delete n[id]
      return n
    })
  }
  /** Chọn phương thức 1 chạm (KV-013): tiền mặt bỏ chia nhiều phương thức; khác → tài khoản nhận đầu tiên. */
  const chooseMethod = (m: PaymentInput['method']) => {
    if (!draft || !catalog) return
    setMulti((x) => {
      const n = { ...x }
      delete n[draft.id]
      return n
    })
    setPaid((x) => ({ ...x, [draft.id]: '' }))
    const funds = catalog.funds.filter((f) => f.type === fundTypeOf(m))
    setQuick((x) => ({
      ...x,
      [draft.id]: m === 'CASH' ? { method: m } : { method: m, fundId: funds[0]?.id },
    }))
  }

  /**
   * Bán khi mất mạng (S19): giữ đúng số tiền màn hình đang hiện (máy chủ không tính lại), lưu hàng đợi, trừ tồn đệm.
   * Vượt tồn trên máy → cảnh báo nhưng vẫn bán (QĐ-03 — máy chủ tạo "Cảnh báo bán âm kho").
   */
  const payOffline = async () => {
    if (!draft || !view || !catalog) return
    if (draft.order) return toast.error('Mất mạng — hóa đơn từ phiếu đặt cần có mạng (để trừ tiền cọc)')
    if (draft.edit) return toast.error(`Mất mạng — sửa hóa đơn ${draft.edit.code} cần có mạng`)
    if (payments.some((p) => p.method === 'VOUCHER' || p.method === 'POINTS'))
      return toast.error('Mất mạng — chưa dùng được voucher / điểm. Bỏ dòng đó hoặc chờ có mạng')
    if (!customer && shortfall.gt(0))
      return toast.error('Khách lẻ không được ghi nợ — thu đủ tiền hoặc chọn / thêm khách (F4)')
    const missingFund = payments.some(
      (p) =>
        p.method !== 'CASH' &&
        p.method !== 'VOUCHER' &&
        p.method !== 'POINTS' &&
        toD(p.amount || '0').gt(0) &&
        !p.fundId,
    )
    if (missingFund) return toast.error('Chọn tài khoản nhận cho chuyển khoản / thẻ / ví')
    const deviceCode = await getMeta('deviceCode')
    if (!deviceCode || !me.deviceId)
      return toast.error('Máy chưa đồng bộ lần nào khi có mạng — chưa bán offline được')
    setBusy(true)
    let takenSeq: number | null = null
    try {
      const key = draft.payKey ?? crypto.randomUUID()
      const seqNo = await nextSeq()
      takenSeq = seqNo
      const code = offlineCode(deviceCode, seqNo)
      const base = invoiceBody(draft, view, {
        warehouseId: wh,
        payments,
        ...(customer ? { overpayHandling: 'CREDIT' as const } : {}),
        ...(draft.soldBy && draft.soldBy !== me.user.id ? { soldBy: draft.soldBy } : {}),
        withPromotions: true,
      })
      const { expectedTotal: _e, ...inv } = base
      const allLines = [...view.lines, ...view.gifts]
      const body = {
        clientUuid: key,
        deviceSeq: seqNo,
        code,
        ...clockStamp(),
        catalogTxid: await catalogMark(),
        cashierId: me.user.id,
        ...(customer?.temp
          ? { tempCustomer: { clientUuid: customer.id, name: customer.name, phone: customer.phone } }
          : {}),
        invoice: {
          ...inv,
          lines: inv.lines.map((l, i) => ({
            ...l,
            unitPrice: allLines[i]!.unitPrice,
            basePrice: allLines[i]!.basePrice,
            vatRate: allLines[i]!.vatRate,
          })),
          surcharges: view.surcharges.map((s) => ({ surchargeTypeId: s.surchargeTypeId, amount: s.amount })),
          taxMode: view.taxMode,
          cashRounding: view.cashRounding,
          computed: {
            payable: view.quote.payable.toString(),
            total: view.quote.total.toString(),
            preTaxTotal: view.quote.preTaxTotal.toString(),
            vatTotal: view.quote.vatTotal.toString(),
          },
        },
      }
      // Trừ tồn đệm theo đơn vị cơ bản; vượt tồn → cảnh báo, vẫn bán.
      const stock: NonNullable<QueuedInvoice['stock']> = []
      const over: string[] = []
      for (const l of [...view.lines, ...view.gifts]) {
        const p = l.product
        if (!p) continue
        // Gói 4: combo trừ tồn từng thành phần.
        for (const part of catalog.stockParts(p)) {
          const q = toD(l.line.qty).times(part.qtyPerUnit)
          if (q.gt(catalog.onHand(wh, part.baseId)) && !over.includes(p.code)) over.push(p.code)
          stock.push({ warehouseId: wh, productId: part.baseId, qty: q.toString() })
        }
      }
      const print = printInput(draft, view, code)
      await enqueue({
        id: key,
        code,
        deviceSeq: seqNo,
        body,
        userId: me.user.id,
        branchId,
        print: print as unknown as Record<string, unknown>,
        stock,
      })
      takenSeq = null
      for (const s of stock) catalog.adjustStock(s.warehouseId, s.productId, toD(s.qty).neg())
      toast.success(`Đã lưu hóa đơn offline ${code} — tự gửi khi có mạng`)
      if (over.length) toast.show(`Vượt tồn trên máy (${over.join(', ')}) — vẫn bán, máy chủ sẽ báo quản lý`)
      setLastInvoice(key)
      lsSet('lastInvoice', key)
      paidAfterProvisional(draft, code, view.quote.payable.toString())
      resetPay(draft.id)
      await closeTab(draft.id)
      void queue.refresh()
      if (autoPrint) void printInvoice(key).catch(() => toast.error('In lỗi — bấm Ctrl+P để in lại'))
      if (drawer && cashGiven.gt(0))
        void openCashDrawer().catch(() => toast.error('Không mở được ngăn kéo tiền — kiểm tra cáp máy in'))
      focusSearch()
    } catch (e) {
      // CR-054: lưu hóa đơn offline lỗi giữa chừng → trả lại số thứ tự, kẻo máy chủ báo nhầm "thiếu hóa đơn" (SEQ_GAP).
      if (takenSeq !== null) await releaseSeq(takenSeq).catch(() => undefined)
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  // ───────────── Phím tắt (04 C1) ─────────────
  useHotkeys(
    {
      F1: () => void addTab(),
      'Ctrl+Tab': () => {
        const i = drafts.findIndex((d) => d.id === active)
        if (drafts.length) setActive(drafts[(i + 1) % drafts.length]!.id)
      },
      F3: () => focusSearch(),
      F4: () => catalog && setCustOpen(true),
      F6: () => {
        setScanAdd1((v) => {
          lsSet('scanAdd1', v ? '0' : '1')
          toast.show(v ? 'Quét mã → nhập số lượng' : 'Quét mã → thêm 1')
          return !v
        })
        const last = draft?.lines[draft.lines.length - 1]
        if (last && scanAdd1)
          setTimeout(() => {
            const el = document.querySelector<HTMLInputElement>(`[data-qty="${last.lineId}"]`)
            el?.focus()
            el?.select()
          }, 0)
      },
      F8: () => {
        const el = payInput.current?.querySelector('input')
        el?.focus()
        el?.select()
      },
      F9: () => void pay(),
      // KV-011: phím như KiotViet — F2 in tự động, F7 mở két, F11 toàn màn hình; in lại chuyển sang Ctrl+P.
      F2: () =>
        setAutoPrint((v) => {
          lsSet('autoPrint', v ? '0' : '1')
          toast.show(v ? 'Tắt in tự động' : 'Bật in tự động')
          return !v
        }),
      F7: () => {
        if (!cashDrawerSupported())
          return toast.show('Trình duyệt này không mở được két tiền (dùng Chrome / Edge)')
        void openCashDrawer(!drawer).catch(() => toast.error('Không mở được két tiền — kiểm tra cáp máy in'))
      },
      F11: () => {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
        else void document.documentElement.requestFullscreen().catch(() => {})
      },
      'Ctrl+P': () => {
        if (lastInvoice) void printInvoice(lastInvoice, true).catch((e) => toast.error(errorText(e)))
        else toast.show('Chưa có hóa đơn vừa bán')
      },
      // Home (ngoài ô nhập): sửa SL dòng cuối.
      Home: () => focusQty(draft?.lines[draft.lines.length - 1]?.lineId),
    },
    !returnOpen,
  )

  if (!draft) return <div className="k-empty">Đang tải…</div>
  const branch = me.branches.find((b) => b.id === branchId)
  const books =
    catalog?.applicableBooks({ userId: me.user.id, customerGroupIds: customer?.groupIds ?? [], at: now }) ??
    []
  const overdue =
    customer?.oldestOpenDebtAt && customer.debtDaysLimit !== null
      ? Date.now() - new Date(customer.oldestOpenDebtAt).getTime() > customer.debtDaysLimit * 86_400_000
      : false
  const overLimit = customer?.debtLimit ? toD(customer.debt).gt(customer.debtLimit) : false
  return (
    <div className="p-app">
      <OwnerAlerts online={online} isOwner={me.user.isOwner} />
      <header className="p-top">
        <ProductBox
          catalog={catalog}
          priceOf={priceOf}
          onPick={addProduct}
          onNotFound={(q) => toast.error(`Không tìm thấy hàng "${q}"`)}
          onCreate={perms.has('catalog.product.create') && online ? (q) => setNewProduct(q) : undefined}
          stockOf={(p) => (catalog && canSeeStock && p.type !== 'SERVICE' ? catalog.available(wh, p) : null)}
          pinned={pinned}
          onTogglePin={(id) =>
            setPinned((x) => {
              const n = x.includes(id) ? x.filter((y) => y !== id) : [...x, id]
              lsSet('pinned', JSON.stringify(n))
              return n
            })
          }
        />
        <div className="p-tabs" role="tablist" aria-label="Hóa đơn đang mở">
          {drafts.map((d) => (
            <button
              key={d.id}
              role="tab"
              aria-selected={d.id === active}
              className={'p-tab' + (d.id === active ? ' p-tab--active' : '')}
              onClick={() => setActive(d.id)}
            >
              {d.title}
              {d.lines.length ? <small> ({d.lines.length})</small> : null}
              <b
                role="button"
                aria-label={`Đóng ${d.title}`}
                onClick={(e) => {
                  e.stopPropagation()
                  if (d.lines.length) setAskClose({ id: d.id, title: d.title, n: d.lines.length })
                  else void discardTab(d.id)
                }}
              >
                ✕
              </b>
            </button>
          ))}
          <button className="p-tab" onClick={() => void addTab()} aria-label="Thêm hóa đơn (F1)">
            +
          </button>
        </div>
        {onSwitchBranch && me.branches.length > 1 ? (
          <select
            className="p-wh"
            aria-label="Chi nhánh"
            title={online ? 'Đổi chi nhánh (không cần đăng nhập lại)' : 'Đổi chi nhánh cần có mạng'}
            value={branchId}
            disabled={!online || switching}
            onChange={(e) => {
              onSwitchBranch(e.target.value).catch((x: unknown) => toast.error(errorText(x)))
            }}
          >
            {me.branches.map((b) => (
              <option key={b.id} value={b.id} disabled={b.status !== 'ACTIVE'}>
                {b.name}
                {b.status !== 'ACTIVE' ? ' (ngừng)' : ''}
              </option>
            ))}
          </select>
        ) : (
          <span className="p-whname" title="Chi nhánh">
            {branch?.name ?? ''}
          </span>
        )}
        {catalog && catalog.warehouses.length > 1 ? (
          <select
            className="p-wh"
            aria-label="Kho bán"
            value={wh}
            onChange={(e) => {
              setWh(e.target.value)
              lsSet(`wh:${branchId}`, e.target.value)
            }}
          >
            {catalog.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="p-whname">{catalog?.warehouses[0]?.name ?? ''}</span>
        )}
        {perms.has('sales.return.create') && (
          <button
            className="p-mode"
            onClick={() => catalog && setReturnOpen(true)}
            disabled={!online}
            title={online ? 'Trả hàng / đổi hàng' : 'Trả hàng cần có mạng'}
          >
            Trả hàng
          </button>
        )}
        {/* 03/12: ca không bắt buộc → chỉ hiện nút khi chi nhánh bật ca hoặc đang có ca mở (mở ca tùy ý ở menu ☰). */}
        {shiftState.cur && (shiftState.cur.required || shift) && (
          <button
            className={'p-mode' + (needShift ? ' p-mode--warn' : '')}
            onClick={() => (shift ? setClosing(shift) : setOpenShift(true))}
            disabled={!online}
            title={
              !online
                ? 'Mở / kết ca cần có mạng'
                : shift
                  ? `Ca ${shift.code} — bấm để kết ca`
                  : 'Mở ca làm việc'
            }
          >
            {shift ? `Kết ca (${shift.code})` : 'Mở ca'}
          </button>
        )}
        <span
          className={'p-net ' + (online ? 'p-net--on' : 'p-net--off')}
          role="status"
          aria-label="Trạng thái mạng"
        >
          {online ? 'Có mạng' : 'Mất mạng'}
        </span>
        {(queue.pending > 0 || queue.errors > 0) && (
          <button
            className={'p-mode' + (unsentTooLong || queue.errors ? ' p-mode--warn' : '')}
            onClick={() => setQueueOpen(true)}
            title="Hóa đơn offline trên máy"
            data-testid="offline-queue"
          >
            {queue.pending > 0 ? `${queue.pending} chờ gửi` : ''}
            {queue.pending > 0 && queue.errors > 0 ? ' · ' : ''}
            {queue.errors > 0 ? `${queue.errors} lỗi` : ''}
          </button>
        )}
        <button
          className="p-sync"
          onClick={() => void sync()}
          disabled={syncing}
          title={syncErr ? `Đồng bộ lỗi: ${syncErr}` : 'Đồng bộ danh mục'}
          aria-label="Đồng bộ danh mục"
        >
          {syncing ? '⟳…' : syncErr ? '⚠' : '⟳'}
        </button>
        <PosMenu
          items={[
            {
              label: 'Báo cáo cuối ngày',
              onClick: () => setMenuDlg('eod'),
              disabled: !online || !perms.has('report.end_of_day.summary'),
              title: !perms.has('report.end_of_day.summary')
                ? 'Chưa được cấp quyền xem báo cáo cuối ngày'
                : undefined,
            },
            {
              label: 'Lập phiếu thu',
              onClick: () => catalog && setMenuDlg('receipt'),
              disabled: !online || !perms.has('cashbook.receipt.create'),
              title: !perms.has('cashbook.receipt.create') ? 'Chưa được cấp quyền lập phiếu thu' : undefined,
            },
            {
              label: 'Lưu giỏ thành phiếu đặt hàng',
              onClick: () => {
                if (!draft?.lines.length) return toast.error('Giỏ hàng trống')
                if (draft.order)
                  return toast.error(`Giỏ này đang lập hóa đơn cho phiếu đặt ${draft.order.code}`)
                if (draft.edit) return toast.error(`Giỏ này đang sửa hóa đơn ${draft.edit.code}`)
                setMenuDlg('order')
              },
              disabled: !online || !perms.has('sales.order.create'),
              title: !perms.has('sales.order.create') ? 'Chưa được cấp quyền đặt hàng' : undefined,
            },
            {
              label: 'Phiếu đặt hàng (lập hóa đơn)',
              onClick: () => setMenuDlg('orders'),
              disabled: !online || !perms.has('sales.order.view'),
              title: !perms.has('sales.order.view') ? 'Chưa được cấp quyền xem đặt hàng' : undefined,
            },
            {
              label: 'Import giỏ hàng từ file',
              onClick: () => catalog && setMenuDlg('import'),
              disabled: !catalog,
            },
            ...(shiftState.cur && !shiftState.cur.required && !shift
              ? [{ label: 'Mở ca (không bắt buộc)', onClick: () => setOpenShift(true), disabled: !online }]
              : []),
            { label: 'Phím tắt', onClick: () => setMenuDlg('keys') },
            { label: 'Đăng xuất', onClick: onLogout },
          ]}
        />
      </header>
      <section className={'p-body' + (mode === 'NORMAL' ? ' p-body--normal' : '')}>
        <div className="p-cart">
          {mode === 'QUICK' && pinned.length > 0 && catalog && (
            <div className="p-pins" aria-label="Hàng ghim">
              {pinned
                .map((id) => catalog.products.get(id))
                .filter((p): p is PosProduct => !!p && p.sellable)
                .map((p) => (
                  <button key={p.id} className="k-btn k-btn--sm" onClick={() => addProduct(p)}>
                    ★ {p.name}
                  </button>
                ))}
            </div>
          )}
          {!catalog ? (
            <div className="k-empty">Đang tải danh mục lần đầu…</div>
          ) : (
            <table className="k-table p-lines">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Mã</th>
                  <th>Tên hàng</th>
                  <th>ĐVT</th>
                  <th className="k-num">SL</th>
                  <th className="k-num">Đơn giá</th>
                  <th className="k-num">Thành tiền</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {view?.lines.map((v, i) => {
                  const l = v.line
                  const p = v.product
                  const units = p ? catalog.unitsOf(p) : []
                  const short = p && p.type !== 'SERVICE' && toD(v.onHand).lt(l.qty || '0')
                  return (
                    <tr key={l.lineId} data-line={p?.code}>
                      <td>{i + 1}</td>
                      <td>{p?.code}</td>
                      <td>
                        {p?.fullName}
                        {short && canSeeStock && <div className="p-warn">Tồn còn {formatQty(v.onHand)}</div>}
                        {v.outsideBook && <div className="p-warn">Ngoài bảng giá</div>}
                        {v.promotionName && <div className="p-promo">KM: {v.promotionName}</div>}
                        {p?.serialTracked && serialOn && (
                          <SerialBox
                            label={`Serial/IMEI dòng ${i + 1}`}
                            serials={l.serials ?? []}
                            onDone={focusSearch}
                            onChange={(next) =>
                              setLine(l.lineId, {
                                serials: next.length ? next : undefined,
                                // Hàng đơn vị cơ bản: SL = số serial (như KiotViet).
                                ...(next.length && toD(p.conversionValue || '1').eq(1)
                                  ? { qty: String(next.length) }
                                  : {}),
                              })
                            }
                          />
                        )}
                        {l.note !== undefined && (
                          <input
                            className="k-input p-small p-note"
                            aria-label={`Ghi chú dòng ${i + 1}`}
                            data-note={l.lineId}
                            placeholder="Ghi chú cho hàng này (in ra hóa đơn)"
                            maxLength={200}
                            value={l.note}
                            onChange={(e) => setLine(l.lineId, { note: e.target.value })}
                            onBlur={(e) => !e.target.value.trim() && setLine(l.lineId, { note: undefined })}
                            onKeyDown={(e) => e.key === 'Enter' && focusSearch()}
                          />
                        )}
                      </td>
                      <td>
                        {units.length > 1 ? (
                          <select
                            className="k-input"
                            aria-label={`Đơn vị dòng ${i + 1}`}
                            value={l.productId}
                            onChange={(e) =>
                              setLine(l.lineId, { productId: e.target.value, unitPrice: null })
                            }
                          >
                            {units.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.unitName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          p?.unitName
                        )}
                      </td>
                      <td className="k-num">
                        <span className="p-qty">
                          <button
                            type="button"
                            className="p-step"
                            tabIndex={-1}
                            aria-label={`Bớt 1 dòng ${i + 1}`}
                            onClick={() => stepQty(l, -1)}
                          >
                            −
                          </button>
                          <QtyInput
                            aria-label={`Số lượng dòng ${i + 1}`}
                            data-qty={l.lineId}
                            value={l.qty}
                            onChange={(q) => setLine(l.lineId, { qty: q })}
                            onKeyDown={(e) => {
                              // KV-007: ↑ / ↓ tăng giảm SL; Enter xuống dòng dưới (dòng cuối → ô tìm hàng); Shift+Enter lên dòng trên.
                              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                e.preventDefault()
                                stepQty(l, e.key === 'ArrowUp' ? 1 : -1)
                              } else if (e.key === 'Enter') {
                                e.preventDefault()
                                const lines = draft.lines
                                if (e.shiftKey) focusQty(lines[i - 1]?.lineId ?? l.lineId)
                                else if (lines[i + 1]) focusQty(lines[i + 1]!.lineId)
                                else focusSearch()
                              }
                            }}
                            style={{ width: 64 }}
                          />
                          <button
                            type="button"
                            className="p-step"
                            tabIndex={-1}
                            aria-label={`Thêm 1 dòng ${i + 1}`}
                            onClick={() => stepQty(l, 1)}
                          >
                            +
                          </button>
                        </span>
                      </td>
                      <td className="k-num">
                        <LinePriceBox
                          view={v}
                          index={i}
                          canEditPrice={perms.has('sales.price.edit')}
                          canDiscount={canDiscountPerm || !!draft.order}
                          onChange={(x) => setLine(l.lineId, x)}
                        />
                      </td>
                      <td className="k-num">{formatMoney(v.grossAmount)}</td>
                      <td className="p-acts">
                        <button
                          className="p-del"
                          title="Thêm dòng mới cùng hàng"
                          aria-label={`Thêm dòng cùng hàng dòng ${i + 1}`}
                          onClick={() => addLineAfter(l)}
                        >
                          +
                        </button>
                        <LineMenu
                          index={i}
                          onNote={() => {
                            if (l.note === undefined) setLine(l.lineId, { note: '' })
                            setTimeout(
                              () =>
                                document
                                  .querySelector<HTMLInputElement>(`[data-note="${l.lineId}"]`)
                                  ?.focus(),
                              0,
                            )
                          }}
                          onDetail={() => p && setDetailOf(p)}
                        />
                        <button
                          className="p-del"
                          aria-label={`Xóa dòng ${i + 1}`}
                          onClick={() => removeLine(l.lineId)}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  )
                })}
                {view?.gifts.map((g, j) => (
                  <tr key={`gift-${j}`} className="p-gift" data-gift={g.product?.code}>
                    <td>🎁</td>
                    <td>{g.product?.code}</td>
                    <td>
                      {g.product?.fullName ?? 'Hàng tặng (chưa có trên máy)'}
                      <div className="p-promo">Tặng — {g.promotionName}</div>
                    </td>
                    <td>{g.product?.unitName}</td>
                    <td className="k-num">{formatQty(g.line.qty)}</td>
                    <td className="k-num">
                      <s className="k-muted">{formatMoney(g.unitPrice)}</s>
                    </td>
                    <td className="k-num">0</td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {catalog && !draft.lines.length && (
            <div className="p-empty-cart">
              <ScanBarcode size={56} strokeWidth={1.4} />
              <div>Chưa có hàng — tìm hàng (F3) hoặc quét mã vạch.</div>
            </div>
          )}
        </div>
        {/* KV-004: Bán thường như KiotViet — giỏ hàng bên trái, lưới hàng hóa bên phải (phân trang). */}
        {mode === 'NORMAL' && catalog && (
          <ProductGrid
            catalog={catalog}
            pinned={pinned}
            priceOf={priceOf}
            stockOf={(p) => (canSeeStock && p.type !== 'SERVICE' ? catalog.available(wh, p) : null)}
            onPick={addProduct}
          />
        )}
        <aside className="p-pay">
          <div className="p-row">
            <span>{me.user.displayName}</span>
            <span className="k-muted" title="Giờ máy chủ">
              {formatDateTime(now.toISOString())}
            </span>
          </div>
          <div className="p-row">
            <button
              className="p-link"
              onClick={() => catalog && setCustOpen(true)}
              aria-label="Chọn khách hàng (F4)"
            >
              Khách (F4)
            </button>
            <b className="p-cust" data-testid="customer">
              {customer ? customer.name : 'Khách lẻ'}
            </b>
          </div>
          {customer && (
            <div className={'p-row p-small' + (overdue || overLimit ? ' p-debt' : '')}>
              <span>
                Nợ hiện tại {formatMoney(customer.debt)}
                {catalog?.setting<boolean>('loyalty_enabled') ? ` · Điểm: ${formatQty(customer.points)}` : ''}
                {overdue ? ' · quá hạn' : ''}
                {overLimit ? ' · vượt hạn mức' : ''}
              </span>
              <button className="p-link" onClick={() => save({ ...draft, customerId: null })}>
                Bỏ chọn
              </button>
            </div>
          )}
          <div className="p-row">
            <span>Bảng giá</span>
            <select
              className="k-input"
              aria-label="Bảng giá"
              value={bookId}
              disabled={!perms.has('sales.price_book.change') && !me.user.isOwner}
              onChange={(e) => chooseBook(e.target.value)}
            >
              <option value={GENERAL_PRICE_BOOK}>Bảng giá chung</option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="p-row">
            <span>Tổng tiền hàng</span>
            <span data-testid="total-goods">{formatMoney(view?.quote.totalGoods.toString())}</span>
          </div>
          <div
            className="p-row"
            hidden={!canDiscountPerm && !draft.order && !toD(draft.discount || '0').gt(0)}
          >
            <span>Giảm giá</span>
            <span className="p-disc">
              {draft.discountIsRatio ? (
                <PercentInput
                  aria-label="Giảm giá hóa đơn %"
                  value={!draft.discount || draft.discount === '0' ? '' : draft.discount}
                  onChange={(x) => save({ ...draft, discount: x || '0' })}
                  style={{ width: 70 }}
                />
              ) : (
                <MoneyInput
                  aria-label="Giảm giá hóa đơn"
                  value={!draft.discount || draft.discount === '0' ? '' : draft.discount}
                  onChange={(x) => save({ ...draft, discount: x || '0' })}
                  style={{ width: 110 }}
                />
              )}
              <button
                className="p-unit"
                aria-label="Đổi kiểu giảm giá hóa đơn"
                onClick={() => save({ ...draft, discountIsRatio: !draft.discountIsRatio, discount: '0' })}
              >
                {draft.discountIsRatio ? '%' : 'đ'}
              </button>
            </span>
          </div>
          {view?.docPromotionId && (
            <div className="p-row p-small p-promo" data-testid="promo-doc">
              <span>Khuyến mại hóa đơn</span>
              <span>−{formatMoney(view.quote.docDiscount.toString())}</span>
            </div>
          )}
          {!!view?.promotions.length && (
            <div className="p-small p-promo" data-testid="promo-list">
              Đang áp: {view.promotions.map((p) => p.name).join(' · ')}
            </div>
          )}
          {view?.surcharges.map((s) => (
            <div className="p-row p-small" key={s.surchargeTypeId}>
              <span>
                <input
                  type="checkbox"
                  checked
                  aria-label={`Bỏ thu khác ${s.name}`}
                  onChange={() =>
                    save({
                      ...draft,
                      surcharges: (draft.surcharges ?? []).filter(
                        (x) => x.surchargeTypeId !== s.surchargeTypeId,
                      ),
                    })
                  }
                />{' '}
                {s.name}
              </span>
              {s.manual ? (
                <MoneyInput
                  aria-label={`Thu khác ${s.name}`}
                  value={s.amount === '0' ? '' : s.amount}
                  onChange={(x) =>
                    save({
                      ...draft,
                      surcharges: (draft.surcharges ?? []).map((y) =>
                        y.surchargeTypeId === s.surchargeTypeId ? { ...y, amount: x } : y,
                      ),
                    })
                  }
                  style={{ width: 100 }}
                />
              ) : (
                <span>{formatMoney(s.amount)}</span>
              )}
            </div>
          ))}
          {catalog &&
            catalog.surchargeTypes.some(
              (s) => !(draft.surcharges ?? []).some((x) => x.surchargeTypeId === s.id),
            ) && (
              <select
                className="k-input p-small"
                aria-label="Thêm thu khác"
                value=""
                onChange={(e) =>
                  e.target.value &&
                  save({
                    ...draft,
                    surcharges: [...(draft.surcharges ?? []), { surchargeTypeId: e.target.value }],
                  })
                }
              >
                <option value="">+ Thu khác</option>
                {catalog.surchargeTypes
                  .filter((s) => !(draft.surcharges ?? []).some((x) => x.surchargeTypeId === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            )}
          {view && view.taxMode !== 'NONE' && (
            <div className="p-row p-small">
              <span>{view.taxMode === 'INCLUSIVE' ? 'Trong đó thuế GTGT' : 'Thuế GTGT'}</span>
              <span>{formatMoney(view.quote.vatTotal.toString())}</span>
            </div>
          )}
          {view && !view.quote.cashRoundingDiff.isZero() && (
            <div className="p-row p-small">
              <span>Làm tròn</span>
              <span>{formatMoney(view.quote.cashRoundingDiff.toString())}</span>
            </div>
          )}
          <div className="p-row p-row--big">
            <span>Khách cần trả</span>
            <span data-testid="payable">{formatMoney(payable)}</span>
          </div>
          {draft.edit && (
            <div className="p-row p-small" data-testid="edit-paid">
              <span>Khách đã trả ({draft.edit.code})</span>
              <span>−{formatMoney(prepaid.toString())}</span>
            </div>
          )}
          {draft.edit && editRefund.gt(0) && (
            <div className="p-row p-small p-warn" data-testid="edit-refund">
              <span>Trả lại khách (hóa đơn giảm)</span>
              <span>{formatMoney(editRefund.toString())}</span>
            </div>
          )}
          {draft.order && (
            <div className="p-row p-small" data-testid="order-deposit">
              <span>Trừ tiền cọc ({draft.order.code})</span>
              <span>−{formatMoney(depositApplied.toString())}</span>
            </div>
          )}
          {online && customer && toD(customer.debt).gt(0) && (
            <label className="p-row p-small">
              <span>
                <input
                  type="checkbox"
                  checked={!!collect[draft.id]}
                  onChange={(e) => setCollect((x) => ({ ...x, [draft.id]: e.target.checked }))}
                />{' '}
                Thu thêm nợ cũ
              </span>
              <span>{formatMoney(customer.debt)}</span>
            </label>
          )}
          <div className="p-methods" role="radiogroup" aria-label="Phương thức thanh toán">
            {(Object.keys(METHOD_LABEL) as PaymentInput['method'][]).map((m) => {
              const on = !multiRows && quickPay.method === m
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={'p-method' + (on ? ' p-method--on' : '')}
                  onClick={() => chooseMethod(m)}
                >
                  {METHOD_LABEL[m]}
                </button>
              )
            })}
          </div>
          {!multiRows && quickPay.method !== 'CASH' && catalog && (
            <div className="p-row p-small">
              <span>{quickPay.method === 'BANK_TRANSFER' ? 'Tài khoản nhận' : 'Nhận vào'}</span>
              {(() => {
                const funds = catalog.funds.filter((f) => f.type === fundTypeOf(quickPay.method))
                return funds.length ? (
                  <select
                    className="k-input p-small"
                    aria-label="Tài khoản nhận"
                    value={quickPay.fundId ?? ''}
                    onChange={(e) =>
                      setQuick((x) => ({
                        ...x,
                        [draft.id]: { method: quickPay.method, fundId: e.target.value || undefined },
                      }))
                    }
                  >
                    {funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                        {f.accountNumber ? ` · ${f.accountNumber}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="p-debt">Chưa có tài khoản — thêm ở Sổ quỹ</span>
                )
              })()}
            </div>
          )}
          <div className="p-row">
            <span>Khách thanh toán (F8)</span>
            {multiRows ? (
              <button className="p-link" onClick={() => setPayOpen(true)}>
                {formatMoney(received.toString())} ({multiRows.map((r) => METHOD_LABEL[r.method]).join(' + ')}
                )
              </button>
            ) : (
              <div ref={payInput} className="p-paid">
                <MoneyInput
                  aria-label="Khách thanh toán"
                  value={paid[draft.id] ?? ''}
                  placeholder={formatMoney(need)}
                  onChange={(x) => setPaid((y) => ({ ...y, [draft.id]: x }))}
                  onKeyDown={(e) => e.key === 'Enter' && void pay()}
                  style={{ width: 130 }}
                />
                <Button size="sm" aria-label="Nhiều phương thức" onClick={() => setPayOpen(true)}>
                  …
                </Button>
              </div>
            )}
          </div>
          {!multiRows && quickPay.method === 'CASH' && toD(need).gt(0) && (
            <div className="p-cash" aria-label="Gợi ý tiền khách đưa">
              {suggestCash(need).map((s) => (
                <button
                  key={s}
                  className="k-btn k-btn--sm"
                  onClick={() => setPaid((y) => ({ ...y, [draft.id]: s }))}
                >
                  {formatMoney(s)}
                </button>
              ))}
            </div>
          )}
          <div className="p-row">
            <span>{shortfall.gt(0) ? (customer ? 'Ghi nợ' : 'Còn thiếu') : 'Tiền thừa trả khách'}</span>
            <b data-testid="change" className={shortfall.gt(0) && !customer ? 'p-debt' : ''}>
              {formatMoney((shortfall.gt(0) ? shortfall : change).toString())}
            </b>
          </div>
          {over.gt(change) && customer && (
            <div className="p-small k-muted">
              Chuyển khoản dư {formatMoney(over.minus(change).toString())} → ghi có cho khách
            </div>
          )}
          <input
            className="k-input p-small"
            aria-label="Ghi chú hóa đơn"
            placeholder="Ghi chú hóa đơn"
            value={draft.note ?? ''}
            onChange={(e) => save({ ...draft, note: e.target.value })}
          />
          {view?.errors.length ? <div className="k-alert k-alert--error">{view.errors[0]}</div> : null}
          {!online && (
            <div className="k-alert" role="status">
              Đang bán offline — hóa đơn lưu trên máy, tự gửi khi có mạng.
            </div>
          )}
          {unsentTooLong && (
            <div className="k-alert k-alert--error" role="alert">
              Có hóa đơn chưa gửi quá 24 giờ — kết nối mạng để gửi hóa đơn.
            </div>
          )}
          <label className="p-row p-small">
            <span>
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => {
                  setAutoPrint(e.target.checked)
                  lsSet('autoPrint', e.target.checked ? '1' : '0')
                }}
              />{' '}
              In hóa đơn khi thanh toán (F2)
            </span>
            <span className="k-muted">{scanAdd1 ? 'Quét: thêm 1' : 'Quét: nhập SL'} (F6)</span>
          </label>
          {cashDrawerSupported() && (
            <label className="p-row p-small">
              <span>
                <input
                  type="checkbox"
                  checked={drawer}
                  onChange={(e) => {
                    const on = e.target.checked
                    setDrawer(on)
                    lsSet('drawer', on ? '1' : '0')
                    // Lần đầu: trình duyệt hỏi chọn cổng máy in (cần thao tác của người dùng) + mở thử.
                    if (on) void openCashDrawer(true).catch(() => toast.error('Chưa chọn được cổng máy in'))
                  }}
                />{' '}
                Mở ngăn kéo khi thu tiền mặt
              </span>
            </label>
          )}
          <label className="p-row p-small">
            <span>Khổ in</span>
            <select
              className="k-input p-small"
              aria-label="Khổ giấy in hóa đơn"
              value={paper}
              onChange={(e) => {
                const v = e.target.value as PaperChoice
                setPaper(v)
                setPaperSetting(v)
              }}
            >
              <option value="K80">K80</option>
              <option value="K57">K57</option>
              <option value="A4">A4</option>
            </select>
          </label>
          {channels.length > 1 && (
            <label className="p-row p-small">
              <span>Kênh bán</span>
              <select
                className="k-input p-small"
                aria-label="Kênh bán"
                value={draft.saleChannelId ?? channels.find((c) => c.isDefault)?.id ?? ''}
                onChange={(e) => save({ ...draft, saleChannelId: e.target.value || null })}
              >
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {canChangeTime && online && (
            <label className="p-row p-small" title="Để trống = giờ lúc bấm Thanh toán">
              <span>Giờ bán</span>
              <input
                type="datetime-local"
                className="k-input p-small"
                aria-label="Giờ bán"
                value={draft.saleTime ? toLocalInput(draft.saleTime) : ''}
                max={toLocalInput(new Date(serverNow()).toISOString())}
                onChange={(e) =>
                  save({ ...draft, saleTime: e.target.value ? new Date(e.target.value).toISOString() : null })
                }
              />
            </label>
          )}
          {canChangeSeller && sellers.length > 1 && (
            <label className="p-row p-small">
              <span>Người bán</span>
              <select
                className="k-input p-small"
                aria-label="Người bán"
                value={draft.soldBy ?? me.user.id}
                onChange={(e) => save({ ...draft, soldBy: e.target.value })}
              >
                {sellers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="p-pay__btns">
            <Button
              className="p-pay__print"
              disabled={!draft.lines.length}
              title="In phiếu tạm tính cho khách xem trước khi trả tiền"
              onClick={printProvisional}
            >
              In tạm tính
            </Button>
            <Button
              variant="primary"
              className="p-pay__btn"
              disabled={busy || !draft.lines.length || !!view?.errors.length}
              onClick={() => void pay()}
            >
              {busy ? 'Đang lập hóa đơn…' : 'Thanh toán (F9)'}
            </Button>
          </div>
          <div className="k-muted p-small">{branch?.name}</div>
        </aside>
      </section>
      <footer className="p-foot">
        {/* KV-012: 2 nút chế độ cố định như KiotViet, nút đang dùng tô đậm. */}
        <span className="p-modes" role="group" aria-label="Chế độ bán">
          {(
            [
              ['QUICK', 'Bán nhanh'],
              ['NORMAL', 'Bán thường'],
            ] as const
          ).map(([m, t]) => (
            <button
              key={m}
              className={'p-modebtn' + (mode === m ? ' p-modebtn--on' : '')}
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m)
                lsSet('mode', m)
              }}
            >
              {t}
            </button>
          ))}
        </span>
        {SHORTCUTS.slice(0, 6).map(([k, t]) => (
          <span key={k}>
            <span className="k-kbd">{k}</span> {t}
          </span>
        ))}
      </footer>
      <EndOfDayDialog open={menuDlg === 'eod'} onClose={() => setMenuDlg('')} />
      <ShortcutsDialog open={menuDlg === 'keys'} onClose={() => setMenuDlg('')} />
      {catalog && (
        <ReceiptDialog
          open={menuDlg === 'receipt'}
          onClose={() => setMenuDlg('')}
          catalog={catalog}
          customer={customer ?? null}
          onDone={() => {
            setMenuDlg('')
            void sync()
          }}
        />
      )}
      {catalog && (
        <SaveOrderDialog
          open={menuDlg === 'order'}
          catalog={catalog}
          body={
            menuDlg === 'order' && draft && view
              ? (invoiceBody(draft, view, {
                  warehouseId: wh,
                  payments: [],
                  ...(draft.soldBy && draft.soldBy !== me.user.id ? { soldBy: draft.soldBy } : {}),
                }) as unknown as Record<string, unknown>)
              : null
          }
          hasCustomer={!!customer}
          total={payable}
          onClose={() => setMenuDlg('')}
          onSaved={(code) => {
            setMenuDlg('')
            toast.success(`Đã lưu phiếu đặt ${code}`)
            if (draft) void closeTab(draft.id)
          }}
        />
      )}
      <ConfirmDialog
        open={!!askClose}
        title={`Đóng ${askClose?.title ?? ''}?`}
        message={`Hóa đơn đang có ${askClose?.n ?? 0} mặt hàng — đóng thì bỏ cả giỏ hàng này.`}
        confirmText="Đóng hóa đơn"
        danger
        onClose={() => setAskClose(null)}
        onConfirm={async () => {
          const id = askClose?.id
          setAskClose(null)
          if (id) await discardTab(id)
        }}
      />
      <PickOrderDialog
        open={menuDlg === 'orders'}
        onClose={() => setMenuDlg('')}
        onPick={(o) => void openOrder(o)}
      />
      {catalog && (
        <ImportCartDialog
          open={menuDlg === 'import'}
          onClose={() => setMenuDlg('')}
          catalog={catalog}
          canEditPrice={perms.has('sales.price.edit')}
          onImport={(ls) => {
            importLines(ls)
            setMenuDlg('')
          }}
        />
      )}
      {catalog && (
        <NewProductDialog
          open={newProduct !== null}
          name={newProduct ?? ''}
          catalog={catalog}
          warehouseId={wh}
          canOpening={
            perms.has('inventory.stocktake.create') &&
            perms.has('inventory.stocktake.complete') &&
            perms.has('cost.view')
          }
          onClose={() => setNewProduct(null)}
          onCreated={async (id) => {
            setNewProduct(null)
            // CR-045: hàng vừa tạo có thể chưa nằm trong lượt đồng bộ ngay sau đó (mốc đồng bộ = giao dịch cũ nhất còn mở)
            // → thử lại vài lượt; vẫn chưa có thì báo, không im lặng bỏ qua.
            for (let k = 0; k < 6; k++) {
              await sync()
              const p = (await Catalog.load(branchId)).products.get(id)
              if (p) return addProduct(p)
              await new Promise((r) => setTimeout(r, 500))
            }
            toast.show('Đã tạo hàng — chưa tải kịp về máy, tìm lại (F3) để thêm vào giỏ')
          }}
        />
      )}
      {catalog && returnOpen && (
        <ReturnScreen
          catalog={catalog}
          online={online}
          canQuick={me.user.isOwner || perms.has('sales.return.without_invoice')}
          onClose={() => setReturnOpen(false)}
          onDone={(code) => {
            setReturnOpen(false)
            toast.success(`Đã lập ${code}`)
            void sync()
          }}
        />
      )}
      {catalog && (
        <CustomerDialog
          open={custOpen}
          catalog={catalog}
          canCreate={perms.has('partners.customer.create')}
          canEdit={perms.has('partners.customer.update')}
          online={online}
          onClose={() => setCustOpen(false)}
          onPick={(c) => {
            if (c) {
              localCustomers.current.set(c.id, c)
              if (!catalog?.customers.has(c.id)) catalog?.customers.set(c.id, c)
            }
            save({ ...draft, customerId: c?.id ?? null })
            setCustOpen(false)
            focusSearch()
          }}
        />
      )}
      {catalog && (
        <PayDialog
          open={payOpen}
          catalog={catalog}
          need={need}
          online={online}
          customerPoints={customer && !customer.temp ? customer.points : null}
          initial={multiRows ?? payments}
          onClose={() => setPayOpen(false)}
          onDone={(rows) => {
            const one = rows.length === 1 ? rows[0]! : null
            setMulti((x) => {
              const n = { ...x }
              if (one) delete n[draft.id]
              else n[draft.id] = rows
              return n
            })
            // 1 phương thức → về hàng nút 1 chạm (giữ tài khoản nhận + số tiền đã nhập).
            if (one) {
              setQuick((x) => ({ ...x, [draft.id]: { method: one.method, fundId: one.fundId } }))
              setPaid((y) => ({ ...y, [draft.id]: toD(one.amount || '0').eq(need) ? '' : one.amount }))
            }
            setPayOpen(false)
          }}
        />
      )}
      <OpenShiftDialog
        open={openShift || (needShift && !!catalog)}
        required={needShift}
        onClose={() => setOpenShift(false)}
        onOpened={(s) => {
          setOpenShift(false)
          toast.success(`Đã mở ca ${s.code}`)
          void shiftState.refresh()
          focusSearch()
        }}
      />
      <CloseShiftDialog
        shift={closing}
        shop={shop}
        onClose={() => setClosing(null)}
        onClosed={() => {
          setClosing(null)
          void shiftState.refresh()
        }}
      />
      {catalog && (
        <ProductDetailDialog
          product={detailOf}
          catalog={catalog}
          price={detailOf ? priceOf(detailOf) : '0'}
          online={online}
          showStock={canSeeStock}
          onClose={() => setDetailOf(null)}
        />
      )}
      <OfflineQueueDialog
        open={queueOpen}
        onClose={() => setQueueOpen(false)}
        onPrint={(id) => void printInvoice(id, true).catch((e) => toast.error(errorText(e)))}
      />
      <Modal
        open={!!changed}
        title="Giá đã thay đổi"
        onClose={() => setChanged(null)}
        footer={
          <>
            <Button onClick={() => setChanged(null)}>Bỏ qua</Button>
            <Button
              variant="primary"
              autoFocus
              onClick={() => {
                const c = changed!
                setChanged(null)
                c.retry(c.newPayable)
              }}
            >
              Đồng ý, thanh toán {formatMoney(changed?.newPayable)}
            </Button>
          </>
        }
      >
        <p>
          Máy chủ tính <b>{formatMoney(changed?.newPayable)}</b> (màn hình đang hiện{' '}
          {formatMoney(changed?.oldPayable)}). Báo khách số mới trước khi thu tiền.
        </p>
        {changed?.lines.map((l) => (
          <div key={l.name} className="p-row p-small">
            <span>{l.name}</span>
            <span>
              {formatMoney(l.oldPrice)} → <b>{formatMoney(l.newPrice)}</b>
            </span>
          </div>
        ))}
      </Modal>
    </div>
  )
}
