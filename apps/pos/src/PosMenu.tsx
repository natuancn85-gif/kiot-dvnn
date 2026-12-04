/**
 * KV-001 (đối chiếu KiotViet): nút ☰ trên màn hình bán — Báo cáo cuối ngày, Lập phiếu thu, Import giỏ hàng từ file,
 * Phím tắt, Mở / kết ca (khi chi nhánh không bắt buộc ca), Đăng xuất.
 */
import { useEffect, useRef, useState } from 'react'
import { toD } from '@kiot/domain-core'
import { Button, ErrorBanner, Modal, MoneyInput, errorText, formatMoney, formatQty, useToast } from '@kiot/ui'
import { api } from './api'
import { type Catalog, type PosCustomer } from './catalog'
import { type ImportLine, csvRows, parseCartRows } from './cart-import'

export type { ImportLine }
import { serverNow } from './clock'

export interface MenuItem {
  label: string
  onClick: () => void
  disabled?: boolean
  title?: string
}

export function PosMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', h)
    window.addEventListener('keydown', k)
    return () => {
      window.removeEventListener('mousedown', h)
      window.removeEventListener('keydown', k)
    }
  }, [open])
  return (
    <div className="p-menu" ref={box}>
      <button className="p-mode" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        ☰
      </button>
      {open && (
        <div className="p-menu__list" role="menu">
          {items.map((x) => (
            <button
              key={x.label}
              role="menuitem"
              disabled={x.disabled}
              title={x.title}
              onClick={() => {
                setOpen(false)
                x.onClick()
              }}
            >
              {x.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Ngày làm việc (giờ Việt Nam) theo đồng hồ máy chủ. */
export const todayVN = (): string =>
  new Date(serverNow()).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })

const METHOD: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví điện tử',
  QR: 'QR',
}

interface EndOfDay {
  date: string
  sales: {
    revenue: string
    returnValue: string
    netRevenue: string
    invoiceCount: string
    returnCount: string
    cancelledCount: string
    discount: string
    debtIncrease: string
  }
  payments: { method: string; amount: string }[]
  cash: { totalIn: string; totalOut: string; net: string }
  products: { productCount: string; qtySold: string; qtyReturned: string }
}

export function EndOfDayDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [date, setDate] = useState(todayVN())
  const [data, setData] = useState<EndOfDay | null>(null)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    // Xóa số cũ khi ĐÓNG hộp: xóa lúc mở thì hộp hiện số lần trước một thoáng rồi trống trơn trong lúc tải.
    if (!open) {
      setErr(null)
      setData(null)
      return
    }
    api.get<EndOfDay>(`/api/v1/reports/end-of-day?date=${date}`).then(setData).catch(setErr)
  }, [open, date])
  const row = (label: string, v: string, money = true) => (
    <div className="p-row" key={label}>
      <span>{label}</span>
      <b>{money ? formatMoney(v) : formatQty(v)}</b>
    </div>
  )
  return (
    <Modal open={open} title="Báo cáo cuối ngày" onClose={onClose}>
      <label className="p-row p-small">
        <span>Ngày</span>
        <input
          type="date"
          className="k-input p-small"
          aria-label="Ngày báo cáo"
          value={date}
          max={todayVN()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
      </label>
      {err ? <ErrorBanner error={err} /> : null}
      {!data && !err && <div className="k-muted">Đang tải…</div>}
      {data && (
        <div className="p-eod">
          <h4>Bán hàng</h4>
          {row('Số hóa đơn', data.sales.invoiceCount, false)}
          {row('Doanh thu', data.sales.revenue)}
          {row('Giảm giá', data.sales.discount)}
          {row('Trả hàng', data.sales.returnValue)}
          {row('Doanh thu thuần', data.sales.netRevenue)}
          {row('Khách nợ thêm', data.sales.debtIncrease)}
          {row('Hóa đơn đã hủy', data.sales.cancelledCount, false)}
          <h4>Thanh toán</h4>
          {data.payments.length ? (
            data.payments.map((p) => row(METHOD[p.method] ?? p.method, p.amount))
          ) : (
            <div className="k-muted p-small">Chưa có</div>
          )}
          <h4>Thu chi</h4>
          {row('Tổng thu', data.cash.totalIn)}
          {row('Tổng chi', data.cash.totalOut)}
          {row('Chênh lệch', data.cash.net)}
          <h4>Hàng hóa</h4>
          {row('Số mặt hàng', data.products.productCount, false)}
          {row('SL bán', data.products.qtySold, false)}
          {row('SL trả', data.products.qtyReturned, false)}
        </div>
      )}
    </Modal>
  )
}

interface VoucherType {
  id: string
  systemCode: string | null
  status: string
}

/** Lập phiếu thu tại quầy: thu nợ khách (tự trừ vào nợ cũ trước) hoặc thu khác. */
export function ReceiptDialog({
  open,
  onClose,
  catalog,
  customer: initial,
  onDone,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  customer: PosCustomer | null
  onDone: () => void
}) {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [customer, setCustomer] = useState<PosCustomer | null>(null)
  const [amount, setAmount] = useState('')
  const [fundId, setFundId] = useState('')
  const [note, setNote] = useState('')
  const [types, setTypes] = useState<VoucherType[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  useEffect(() => {
    if (!open) return
    setCustomer(initial)
    setQ('')
    setAmount(initial && toD(initial.debt).gt(0) ? initial.debt : '')
    setFundId(catalog.cashFund()?.id ?? catalog.funds[0]?.id ?? '')
    setNote('')
    setErr(null)
    setKey(crypto.randomUUID())
    api
      .get<{ items: VoucherType[] }>('/api/v1/cashbook/voucher-types?direction=IN')
      .then((r) => setTypes(r.items.filter((t) => t.status === 'ACTIVE'))) // CR-045: loại thu đã ngừng không dùng được
      .catch(setErr)
  }, [open])
  const found = q.trim() ? catalog.searchCustomers(q, 8) : []
  const type =
    types.find((t) => t.systemCode === (customer ? 'DEBT_COLLECTION' : 'OTHER_INCOME')) ??
    types.find((t) => !t.systemCode) ??
    types[0]
  const fund = catalog.funds.find((f) => f.id === fundId)
  const submit = async () => {
    if (!toD(amount || '0').gt(0)) return setErr(new Error('Nhập số tiền thu'))
    if (!type) return setErr(new Error('Chưa có loại thu — tạo ở trang quản lý Sổ quỹ'))
    setBusy(true)
    setErr(null)
    try {
      const r = await api.command<{ code: string }>(
        '/api/v1/cashbook/cash-docs',
        {
          docType: 'PT',
          fundId,
          voucherTypeId: type.id,
          method: fund?.type === 'CASH' ? 'CASH' : fund?.type === 'WALLET' ? 'WALLET' : 'BANK_TRANSFER',
          amount,
          ...(customer
            ? { partnerType: 'CUSTOMER', partnerId: customer.id, allocationMode: 'AUTO_OLDEST' }
            : {}),
          note: note.trim() || null,
        },
        key,
      )
      toast.success(`Đã lập ${r.code}`)
      onDone()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      title="Lập phiếu thu"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button variant="primary" disabled={busy || !fundId} onClick={() => void submit()}>
            {busy ? 'Đang lưu…' : 'Lưu phiếu thu'}
          </Button>
        </>
      }
    >
      {err ? <ErrorBanner error={err} /> : null}
      <div className="k-field">
        <label>Khách hàng (trống = thu khác)</label>
        {customer ? (
          <div className="p-row">
            <span>
              {customer.name} {customer.phone ? `· ${customer.phone}` : ''} — nợ {formatMoney(customer.debt)}
            </span>
            <Button size="sm" onClick={() => setCustomer(null)}>
              Bỏ chọn
            </Button>
          </div>
        ) : (
          <>
            <input
              className="k-input"
              aria-label="Tìm khách"
              placeholder="Tên, mã hoặc SĐT khách"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {found.map((c) => (
              <button
                key={c.id}
                type="button"
                className="p-suggest"
                onClick={() => {
                  setCustomer(c)
                  if (toD(c.debt).gt(0) && !amount) setAmount(c.debt)
                }}
              >
                {c.name} {c.phone ? `· ${c.phone}` : ''} — nợ {formatMoney(c.debt)}
              </button>
            ))}
          </>
        )}
      </div>
      <div className="k-field">
        <label>Số tiền thu</label>
        <MoneyInput aria-label="Số tiền thu" value={amount} onChange={setAmount} />
      </div>
      <div className="k-field">
        <label>Thu vào</label>
        <select
          className="k-input"
          aria-label="Quỹ nhận"
          value={fundId}
          onChange={(e) => setFundId(e.target.value)}
        >
          {catalog.funds.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      <div className="k-field">
        <label>Ghi chú</label>
        <input
          className="k-input"
          aria-label="Ghi chú phiếu thu"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {customer && <div className="k-muted p-small">Tiền thu tự trừ vào hóa đơn nợ cũ nhất trước.</div>}
    </Modal>
  )
}

async function readRows(f: File): Promise<string[][]> {
  if (/\.csv$/i.test(f.name) || f.type === 'text/csv') return csvRows(await f.text())
  const { default: ExcelJS } = await import('exceljs/dist/exceljs.min.js')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await f.arrayBuffer())
  const ws = wb.worksheets[0]
  const out: string[][] = []
  ws?.eachRow({ includeEmpty: false }, (row) => {
    const raw = Array.isArray(row.values) ? (row.values as unknown[]) : []
    const vals = raw.slice(1).map((v) => {
      if (v === null || v === undefined) return ''
      if (typeof v === 'object' && v && 'result' in v) return String((v as { result: unknown }).result ?? '')
      if (typeof v === 'object' && v && 'text' in v) return String((v as { text: unknown }).text ?? '')
      return String(v)
    })
    out.push(vals)
  })
  return out
}

/** Import giỏ hàng từ file Excel / CSV (cột Mã hàng, Số lượng, Đơn giá tùy chọn) vào hóa đơn đang mở. */
export function ImportCartDialog({
  open,
  onClose,
  catalog,
  canEditPrice,
  onImport,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  canEditPrice: boolean
  onImport: (lines: ImportLine[]) => void
}) {
  const [res, setRes] = useState<{ lines: ImportLine[]; errors: string[] } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setRes(null)
      setErr(null)
    }
  }, [open])
  return (
    <Modal
      open={open}
      title="Import giỏ hàng từ file"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!res?.lines.length}
            onClick={() =>
              res && onImport(res.lines.map((l) => (canEditPrice ? l : { ...l, unitPrice: null })))
            }
          >
            Thêm {res?.lines.length ?? 0} dòng vào giỏ
          </Button>
        </>
      }
    >
      <p className="p-small k-muted">
        File Excel (.xlsx) hoặc CSV, dòng đầu là tiêu đề: <b>Mã hàng</b>, <b>Số lượng</b>, <b>Đơn giá</b>{' '}
        (không bắt buộc{canEditPrice ? '' : ' — bạn không có quyền sửa giá nên bỏ qua cột này'}).
      </p>
      <input
        type="file"
        aria-label="Chọn file giỏ hàng"
        accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (!f) return
          setErr(null)
          readRows(f)
            .then((rows) => setRes(parseCartRows(rows, catalog)))
            .catch((x: unknown) => setErr(`Không đọc được file: ${errorText(x)}`))
        }}
      />
      {err && <div className="k-alert k-alert--error">{err}</div>}
      {res && (
        <div className="p-small">
          <div>Đọc được {res.lines.length} dòng.</div>
          {res.errors.slice(0, 20).map((e) => (
            <div key={e} className="p-warn">
              {e}
            </div>
          ))}
          {res.errors.length > 20 && <div className="p-warn">… và {res.errors.length - 20} lỗi khác</div>}
        </div>
      )}
    </Modal>
  )
}

export const SHORTCUTS: [string, string][] = [
  ['F1', 'Hóa đơn mới'],
  ['F3', 'Tìm hàng'],
  ['F4', 'Khách hàng'],
  ['F6', 'Quét thêm 1 / nhập SL'],
  ['F8', 'Khách thanh toán'],
  ['F9', 'Thanh toán'],
  ['F2', 'Bật / tắt in tự động'],
  ['F7', 'Mở két tiền'],
  ['F11', 'Toàn màn hình'],
  ['↑ ↓', 'Tăng / giảm SL'],
  ['Enter', 'Dòng dưới (Shift: dòng trên)'],
  ['Ctrl+P', 'In lại'],
  ['Ctrl+Tab', 'Đổi hóa đơn'],
]

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="Phím tắt" onClose={onClose}>
      <table className="k-table">
        <tbody>
          {SHORTCUTS.map(([k, t]) => (
            <tr key={k}>
              <td>
                <span className="k-kbd">{k}</span>
              </td>
              <td>{t}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
