/**
 * H10 (KV-045, KV-052): lịch sử chứng từ của khách / NCC trong màn hình chi tiết + xuất file công nợ.
 * Chỉ đọc qua API danh sách chứng từ sẵn có (lọc theo khách / NCC). Bấm mã phiếu → mở danh sách chứng từ tìm đúng mã.
 */
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import type {
  OrderSummaryDto,
  Page,
  PartnerHistoryRowDto,
  PurchaseReceiptListItemDto,
} from '@kiot/api-client'
import { Badge, Button, downloadText, formatDateTime, formatMoney, toCsv, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { RETURN_TYPE, type InvoiceListItem, type ReturnListItem } from '../sales/types'

export const DOC_LABEL: Record<string, string> = {
  HD: 'Hóa đơn',
  TH: 'Trả hàng',
  PN: 'Nhập hàng',
  THN: 'Trả hàng nhập',
  PT: 'Phiếu thu',
  PC: 'Phiếu chi',
  CKTT: 'Chiết khấu TT',
  DCN: 'Điều chỉnh',
  DH: 'Đặt hàng',
}

/** Đường dẫn mở chứng từ theo loại (danh sách tìm đúng mã). */
const DOC_PATH: Record<string, string> = {
  HD: '/invoices',
  TH: '/returns',
  PN: '/purchase-receipts',
  THN: '/purchase-returns',
  PT: '/cashbook',
  PC: '/cashbook',
  DH: '/orders',
}

export function DocLink({ docType, code }: { docType: string; code: string }) {
  const nav = useNavigate()
  const path = DOC_PATH[docType]
  if (!path) return <>{code}</>
  return (
    <a
      href={`${path}?q=${encodeURIComponent(code)}`}
      onClick={(e) => {
        e.preventDefault()
        nav(`${path}?q=${encodeURIComponent(code)}`)
      }}
    >
      {code}
    </a>
  )
}

/** Xuất toàn bộ lịch sử công nợ (mới nhất trước) ra file Excel (CSV), giống "Xuất file công nợ" của KiotViet. */
export function DebtExportButton({
  kind,
  id,
  code,
}: {
  kind: 'customers' | 'suppliers'
  id: string
  code: string
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const all: PartnerHistoryRowDto[] = []
      let cursor: string | null | undefined
      do {
        const p: Page<PartnerHistoryRowDto> = await api.get(`/api/v1/partners/${kind}/${id}/history`, {
          limit: '500',
          ...(cursor ? { cursor } : {}),
        })
        all.push(...p.items)
        cursor = p.nextCursor
      } while (cursor)
      downloadText(
        `cong-no-${code}.csv`,
        toCsv<PartnerHistoryRowDto>(
          [
            { key: 'docCode', title: 'Mã phiếu' },
            { key: 'txnTime', title: 'Thời gian', exportValue: (h) => formatDateTime(h.txnTime) },
            {
              key: 'docType',
              title: 'Loại',
              exportValue: (h) => (DOC_LABEL[h.docType] ?? h.docType) + (h.isReversal ? ' (hủy)' : ''),
            },
            { key: 'amountChange', title: 'Giá trị' },
            { key: 'balanceAfter', title: kind === 'customers' ? 'Dư nợ khách hàng' : 'Dư nợ NCC' },
          ],
          all,
        ),
      )
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button size="sm" disabled={busy} onClick={() => void run()}>
      Xuất file công nợ
    </Button>
  )
}

interface DocRow {
  key: string
  docType: string
  code: string
  txnTime: string
  kind: string
  person: string | null
  total: string
  cancelled: boolean
  statusText: string
}

const StatusCell = ({ r }: { r: DocRow }) => (
  <Badge tone={r.cancelled ? 'danger' : 'success'}>{r.statusText}</Badge>
)

function DocTable({ rows, empty, personTitle }: { rows: DocRow[]; empty: string; personTitle: string }) {
  return (
    <table className="k-table" data-testid="partner-docs">
      <thead>
        <tr>
          <th>Mã phiếu</th>
          <th>Thời gian</th>
          <th>Loại</th>
          <th>{personTitle}</th>
          <th className="k-num">Tổng cộng</th>
          <th>Trạng thái</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td>
              <DocLink docType={r.docType} code={r.code} />
            </td>
            <td>{formatDateTime(r.txnTime)}</td>
            <td>{r.kind}</td>
            <td>{r.person}</td>
            <td className="k-num">{formatMoney(r.total)}</td>
            <td>
              <StatusCell r={r} />
            </td>
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td colSpan={6} className="k-muted">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

const byTimeDesc = (a: DocRow, b: DocRow) => (a.txnTime < b.txnTime ? 1 : a.txnTime > b.txnTime ? -1 : 0)

/** Tab "Lịch sử bán / trả hàng" của khách (100 phiếu gần nhất mỗi loại). */
export function CustomerSalesHistory({ customerId }: { customerId: string }) {
  const s = useSession()
  const [rows, setRows] = useState<DocRow[] | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      const out: DocRow[] = []
      if (s.can('sales.invoice.view')) {
        const p = await api.get<Page<InvoiceListItem>>('/api/v1/sales/invoices', {
          customerId,
          status: 'COMPLETED,CANCELLED',
          limit: '100',
        })
        for (const i of p.items)
          out.push({
            key: 'HD' + i.id,
            docType: 'HD',
            code: i.code,
            txnTime: i.txnTime,
            kind: 'Bán hàng',
            person: i.soldByName,
            total: i.total,
            cancelled: i.status === 'CANCELLED',
            statusText: i.status === 'CANCELLED' ? 'Đã hủy' : 'Hoàn thành',
          })
      }
      if (s.can('sales.return.view')) {
        const p = await api.get<Page<ReturnListItem>>('/api/v1/sales/returns', { customerId, limit: '100' })
        for (const r of p.items)
          out.push({
            key: 'TH' + r.id,
            docType: 'TH',
            code: r.code,
            txnTime: r.txnTime,
            kind: `Trả hàng · ${RETURN_TYPE[r.type] ?? r.type}`,
            person: r.receivedByName ?? r.createdByName ?? null,
            total: r.payable ?? r.totalReturn,
            cancelled: r.status === 'CANCELLED',
            statusText: r.status === 'CANCELLED' ? 'Đã hủy' : 'Đã trả',
          })
      }
      if (live) setRows(out.sort(byTimeDesc))
    })().catch(() => live && setRows([]))
    return () => {
      live = false
    }
  }, [customerId])
  if (!rows) return <p className="k-muted">Đang tải…</p>
  return <DocTable rows={rows} empty="Chưa có hóa đơn / phiếu trả" personTitle="Người bán / nhận trả" />
}

/** Tab "Lịch sử đặt hàng" của khách. */
export function CustomerOrderHistory({ customerId }: { customerId: string }) {
  const [rows, setRows] = useState<DocRow[] | null>(null)
  useEffect(() => {
    let live = true
    void api
      .get<OrderSummaryDto[]>('/api/v1/sales/orders', { customerId })
      .then(
        (list) =>
          live &&
          setRows(
            list.map((o) => ({
              key: o.id,
              docType: 'DH',
              code: o.code,
              txnTime: o.txnTime,
              kind: 'Đặt hàng',
              person: o.createdByName,
              total: o.total,
              cancelled: o.state === 'CANCELLED',
              statusText: ORDER_STATE[o.state] ?? o.state,
            })),
          ),
      )
      .catch(() => live && setRows([]))
    return () => {
      live = false
    }
  }, [customerId])
  if (!rows) return <p className="k-muted">Đang tải…</p>
  return <DocTable rows={rows} empty="Chưa có phiếu đặt hàng" personTitle="Người tạo" />
}

const ORDER_STATE: Record<string, string> = {
  OPEN: 'Phiếu tạm',
  DELIVERING: 'Đang giao',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
}

interface PrItem {
  id: string
  code: string
  status: string
  txnTime: string
  totalReturn: string
  payable?: string
  createdByName?: string | null
  returnedByName?: string | null
}

/** Tab "Lịch sử nhập / trả hàng" của NCC (100 phiếu gần nhất mỗi loại). */
export function SupplierDocHistory({ supplierId }: { supplierId: string }) {
  const s = useSession()
  const [rows, setRows] = useState<DocRow[] | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      const out: DocRow[] = []
      if (s.can('purchasing.receipt.view')) {
        const p = await api.get<Page<PurchaseReceiptListItemDto>>('/api/v1/purchasing/purchase-receipts', {
          supplierId,
          status: 'COMPLETED,CANCELLED',
          limit: '100',
        })
        for (const r of p.items)
          out.push({
            key: 'PN' + r.id,
            docType: 'PN',
            code: r.code,
            txnTime: r.txnTime,
            kind: 'Nhập hàng',
            person: r.createdByName ?? null,
            total: r.totalPayable,
            cancelled: r.status === 'CANCELLED',
            statusText: r.status === 'CANCELLED' ? 'Đã hủy' : 'Đã nhập hàng',
          })
      }
      if (s.can('purchasing.return.view')) {
        const p = await api.get<Page<PrItem>>('/api/v1/purchasing/purchase-returns', {
          supplierId,
          limit: '100',
        })
        for (const r of p.items)
          out.push({
            key: 'THN' + r.id,
            docType: 'THN',
            code: r.code,
            txnTime: r.txnTime,
            kind: 'Trả hàng nhập',
            person: r.returnedByName ?? r.createdByName ?? null,
            total: r.payable ?? r.totalReturn,
            cancelled: r.status === 'CANCELLED',
            statusText: r.status === 'CANCELLED' ? 'Đã hủy' : 'Đã trả hàng',
          })
      }
      if (live) setRows(out.sort(byTimeDesc))
    })().catch(() => live && setRows([]))
    return () => {
      live = false
    }
  }, [supplierId])
  if (!rows) return <p className="k-muted">Đang tải…</p>
  return (
    <DocTable rows={rows} empty="Chưa có phiếu nhập / trả hàng nhập" personTitle="Người tạo / người trả" />
  )
}
