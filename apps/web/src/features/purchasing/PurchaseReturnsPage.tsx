/**
 * Trả hàng nhập (S13, 05 C4b): danh sách; chi tiết + hủy (QĐ-11 = B); lập phiếu theo phiếu nhập (mở từ phiếu nhập:
 * /purchase-returns/new?receiptId=) hoặc trả nhanh (chọn NCC + hàng). Giá trả mặc định do máy chủ gợi ý.
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import type {
  FundDto,
  Page,
  PostResultDto,
  ProductLookupDto,
  SupplierDto,
  WarehouseDto,
} from '@kiot/api-client'
import { businessDate, toD } from '@kiot/domain-core'
import {
  MultiSelect,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Modal,
  MoneyInput,
  PageHeader,
  PriceInput,
  QtyInput,
  SearchSuggest,
  SelectField,
  formatDateTime,
  formatMoney,
  formatQty,
  supplierReturnPrintData,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { SerialBox } from '../../lib/SerialBox'
import { InfoGrid, useBranchName } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { useBranchSetting } from '../../lib/use-branch-setting'
import { UserMultiSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'
import { ChangeTimeButton } from '../platform/ChangeTimeButton'
import { DOC_CANCEL } from '../../lib/doc-cancel'

interface PrListItem {
  id: string
  code: string
  status: string
  txnTime: string
  receipt: { id: string; code: string } | null
  supplier: { id: string; code: string; name: string } | null
  totalReturn: string
  refundableCosts: string
  supplierPaid: string
  debtChange: string
  /** H10 (KV-061) — chỉ có ở danh sách. */
  payable?: string
  totalQty?: string
  itemCount?: number
  createdByName?: string | null
  returnedByName?: string | null
}
interface PrDetail extends PrListItem {
  branchId: string
  warehouseName: string | null
  note: string | null
  cancelledAt: string | null
  cancelReason: string | null
  lines: {
    id: string
    productCode: string
    productName: string
    unitName: string
    qty: string
    returnPrice: string
    returnValue: string
    costAdjustment?: string
    serials?: string[] | null
  }[]
  vouchers: { id: string; code: string; amount: string; txnTime: string; isReversal: boolean }[]
}
interface PrReturnable {
  receipt: { id: string; code: string; status: string; supplierId: string | null; warehouseId: string }
  refundableCostTotal: string
  lines: {
    purchaseReceiptLineId: string
    productId: string
    code: string
    name: string
    unitName: string
    qty: string
    qtyReturned: string
    remaining: string
    returnPrice: string
    conversionValue?: string
    isSerialTracked?: boolean
  }[]
}
interface PrPreview {
  lines: { productId: string; qty: string; returnPrice: string; returnValue: string }[]
  totalReturn: string
  refundableCosts: string
  supplierPaid: string
  debtChange: string
}

function Detail({
  id,
  onClose,
  onChanged,
}: {
  id: string | null
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const branchName = useBranchName()
  const [d, setD] = useState<PrDetail | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const [withVoucher, setWithVoucher] = useState(true)
  const key = useMemo(() => crypto.randomUUID(), [cancel, id])
  const load = async () => id && setD(await api.get<PrDetail>(`/api/v1/purchasing/purchase-returns/${id}`))
  useEffect(() => {
    setD(null)
    void load().catch(setErr)
  }, [id])
  if (!id) return null
  return (
    <Modal open wide title={d ? `Trả hàng nhập ${d.code}` : 'Trả hàng nhập'} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <InfoGrid
            items={[
              { label: 'Thời gian', value: formatDateTime(d.txnTime) },
              {
                label: 'Trạng thái',
                value: (
                  <Badge tone={d.status === 'COMPLETED' ? 'success' : 'danger'}>
                    {d.status === 'COMPLETED' ? 'Đã trả hàng' : 'Đã hủy'}
                  </Badge>
                ),
              },
              { label: 'Nhà cung cấp', value: d.supplier ? `${d.supplier.code} — ${d.supplier.name}` : '—' },
              { label: 'Phiếu nhập gốc', value: d.receipt?.code },
              { label: 'Chi nhánh', value: branchName(d.branchId) },
              { label: 'Kho xuất trả', value: d.warehouseName },
              { label: 'Người trả', value: d.returnedByName },
              { label: 'Người tạo', value: d.createdByName },
              { label: 'Ghi chú', value: d.note, wide: true },
              !!d.cancelReason && {
                label: 'Lý do hủy',
                value: `${d.cancelReason}${d.cancelledAt ? ` — ${formatDateTime(d.cancelledAt)}` : ''}`,
                wide: true,
              },
            ]}
          />
          <table className="k-table">
            <thead>
              <tr>
                <th>Mã hàng</th>
                <th>Tên hàng</th>
                <th className="k-num">SL</th>
                <th className="k-num">Giá trả</th>
                <th className="k-num">Giá trị trả</th>
                {s.can('cost.view') && <th className="k-num">Chênh lệch giá vốn</th>}
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.productCode}</td>
                  <td>
                    {l.productName} {l.unitName && <span className="k-muted">({l.unitName})</span>}
                    {l.serials?.length ? (
                      <div className="k-muted" data-serials style={{ fontSize: 12 }}>
                        Serial/IMEI: {l.serials.join(', ')}
                      </div>
                    ) : null}
                  </td>
                  <td className="k-num">{formatQty(l.qty)}</td>
                  <td className="k-num">{formatMoney(l.returnPrice)}</td>
                  <td className="k-num">{formatMoney(l.returnValue)}</td>
                  {s.can('cost.view') && <td className="k-num">{formatMoney(l.costAdjustment ?? '')}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="k-table k-table--plain" style={{ maxWidth: 380, marginLeft: 'auto' }}>
            <tbody>
              <tr>
                <td>Giá trị trả</td>
                <td className="k-num">{formatMoney(d.totalReturn)}</td>
              </tr>
              <tr>
                <td>Chi phí hoàn</td>
                <td className="k-num">{formatMoney(d.refundableCosts)}</td>
              </tr>
              <tr>
                <td>
                  <b>NCC trả tiền</b>
                </td>
                <td className="k-num">
                  <b>{formatMoney(d.supplierPaid)}</b>
                </td>
              </tr>
              <tr>
                <td>Công nợ NCC</td>
                <td className="k-num">{formatMoney(d.debtChange)}</td>
              </tr>
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <PrintButton docType="THN" data={(shop) => supplierReturnPrintData(shop, d)} />
            {d.status === 'COMPLETED' && (
              <ChangeTimeButton
                docType="THN"
                docId={d.id}
                code={d.code}
                txnTime={d.txnTime}
                onChanged={() => {
                  onChanged()
                  void load().catch(setErr)
                }}
              />
            )}
            {d.status === 'COMPLETED' && s.can('purchasing.return.cancel') && s.can(DOC_CANCEL) && (
              <Button variant="danger" onClick={() => setCancel(true)}>
                Hủy phiếu
              </Button>
            )}
          </div>
          <ConfirmDialog
            open={cancel}
            danger
            requireReason
            title={`Hủy ${d.code}`}
            message="Ghi đảo tại lúc hủy: hàng nhập lại kho đúng giá trị đã trả, đảo công nợ NCC."
            extra={
              d.vouchers.length ? (
                <Checkbox
                  label="Hủy kèm phiếu thu NCC trả tiền"
                  checked={withVoucher}
                  onChange={setWithVoucher}
                />
              ) : undefined
            }
            confirmText="Hủy phiếu"
            onClose={() => setCancel(false)}
            onConfirm={async (reason) => {
              setCancel(false)
              try {
                await api.command(
                  `/api/v1/purchasing/purchase-returns/${d.id}/cancel`,
                  { reason, cancelLinkedVouchers: withVoucher },
                  key,
                )
                toast.success('Đã hủy phiếu')
                onChanged()
                await load()
              } catch (e) {
                setErr(e)
              }
            }}
          />
        </>
      )}
    </Modal>
  )
}

export function PurchaseReturnsPage() {
  const s = useSession()
  const nav = useNavigate()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>(() => ({
    from: new URLSearchParams(window.location.search).get('q') ? '2020-01-01' : today.slice(0, 8) + '01',
    to: today,
  }))
  // Mở từ thẻ kho (S14): ?q=<mã chứng từ>.
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  const [open, setOpen] = useState<string | null>(null)
  // H10 (KV-061): lọc trạng thái, người tạo, người trả.
  const [status, setStatus] = useState<string[]>([])
  const [createdBy, setCreatedBy] = useState<string[]>([])
  const [returnedBy, setReturnedBy] = useState<string[]>([])
  const users = useBranchUsers()
  const page = usePage<PrListItem>(
    (cursor) =>
      api.get<Page<PrListItem>>('/api/v1/purchasing/purchase-returns', {
        from: range.from,
        to: range.to,
        q,
        ...(status.length ? { status: status.join(',') } : {}),
        ...(createdBy.length ? { createdBy: createdBy.join(',') } : {}),
        ...(returnedBy.length ? { returnedBy: returnedBy.join(',') } : {}),
        cursor,
      }),
    [range.from, range.to, q, status.join(','), createdBy.join(','), returnedBy.join(','), s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader
        title="Trả hàng nhập"
        actions={
          s.can('purchasing.return.create') && (
            <Button variant="primary" onClick={() => nav('/purchase-returns/new')}>
              + Trả hàng nhập
            </Button>
          )
        }
      />
      <div style={{ marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="purchase-returns"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="tra-hang-nhap"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 260 }}
              placeholder="Tìm mã phiếu, NCC"
              aria-label="Tìm phiếu trả hàng nhập"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <MultiSelect
              label="Trạng thái"
              options={[
                { value: 'COMPLETED', label: 'Đã trả hàng' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
              value={status}
              onChange={setStatus}
            />
            <UserMultiSelect label="Người tạo" users={users} value={createdBy} onChange={setCreatedBy} />
            <UserMultiSelect label="Người trả" users={users} value={returnedBy} onChange={setReturnedBy} />
          </>
        }
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 130 },
          {
            key: 'txnTime',
            title: 'Thời gian',
            width: 150,
            render: (x) => formatDateTime(x.txnTime),
            exportValue: (x) => x.txnTime,
          },
          {
            key: 'supplier',
            title: 'Nhà cung cấp',
            render: (x) => x.supplier?.name ?? '',
            exportValue: (x) => x.supplier?.name ?? '',
          },
          {
            key: 'receipt',
            title: 'Phiếu nhập',
            width: 130,
            render: (x) => x.receipt?.code ?? 'Trả nhanh',
            exportValue: (x) => x.receipt?.code ?? '',
          },
          {
            key: 'itemCount',
            title: 'Số mặt hàng',
            align: 'right',
            width: 100,
            hidden: true,
            render: (x) => x.itemCount ?? '',
          },
          {
            key: 'totalQty',
            title: 'Tổng số lượng',
            align: 'right',
            width: 110,
            render: (x) => formatQty(x.totalQty ?? '0'),
          },
          {
            key: 'createdByName',
            title: 'Người tạo',
            width: 130,
            hidden: true,
            render: (x) => x.createdByName ?? '',
          },
          {
            key: 'returnedByName',
            title: 'Người trả',
            width: 130,
            hidden: true,
            render: (x) => x.returnedByName ?? '',
          },
          {
            key: 'totalReturn',
            title: 'Giá trị trả',
            align: 'right',
            width: 120,
            render: (x) => formatMoney(x.totalReturn),
          },
          {
            key: 'payable',
            title: 'NCC cần trả',
            align: 'right',
            width: 120,
            render: (x) => formatMoney(x.payable ?? x.totalReturn),
          },
          {
            key: 'supplierPaid',
            title: 'NCC đã trả',
            align: 'right',
            width: 110,
            render: (x) => formatMoney(x.supplierPaid),
          },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 110,
            render: (x) => (
              <Badge tone={x.status === 'COMPLETED' ? 'success' : 'danger'}>
                {x.status === 'COMPLETED' ? 'Đã trả hàng' : 'Đã hủy'}
              </Badge>
            ),
            exportValue: (x) => x.status,
          },
        ]}
      />
      <Detail id={open} onClose={() => setOpen(null)} onChanged={() => void page.reload()} />
    </div>
  )
}

interface QLine {
  key: string
  receiptLineId?: string
  productId: string
  code: string
  name: string
  remaining?: string
  qty: string
  price: string
  /** CR-035: Serial/IMEI (trả hết dòng phiếu nhập mà bỏ trống → máy chủ tự lấy serial của dòng). */
  serialTracked?: boolean
  conv?: string
  serials?: string[]
}

export function PurchaseReturnEditorPage() {
  const nav = useNavigate()
  const toast = useToast()
  const s = useSession()
  const serialOn = useBranchSetting<boolean>('serial_tracking_enabled') === true
  const [params] = useSearchParams()
  const receiptId = params.get('receiptId')
  const [ret, setRet] = useState<PrReturnable | null>(null)
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(null)
  const [lines, setLines] = useState<QLine[]>([])
  const [costs, setCosts] = useState('')
  const [paid, setPaid] = useState('')
  const [funds, setFunds] = useState<FundDto[]>([])
  const [fundId, setFundId] = useState('')
  const [pv, setPv] = useState<PrPreview | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [whId, setWhId] = useState('')
  const key = useMemo(() => crypto.randomUUID(), [])
  useEffect(() => {
    // CR-044 (T4): trả nhanh có ô "Kho trả", mặc định kho chính của chi nhánh.
    void api
      .get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')
      .then((r) => {
        const ws = r.items.filter((w) => w.status === 'ACTIVE')
        setWarehouses(ws)
        setWhId(ws.find((w) => w.isDefault)?.id ?? ws[0]?.id ?? '')
      })
      .catch(() => {})
    void api
      .get<{ items: FundDto[] }>('/api/v1/cashbook/funds')
      .then((r) => {
        setFunds(r.items)
        setFundId(r.items.find((f) => f.type === 'CASH')?.id ?? '')
      })
      .catch(() => {})
  }, [s.branchId])
  useEffect(() => {
    if (!receiptId) return
    void api
      .get<PrReturnable>(`/api/v1/purchasing/purchase-receipts/${receiptId}/returnable`)
      .then((r) => {
        setRet(r)
        setLines(
          r.lines.map((l) => ({
            key: l.purchaseReceiptLineId,
            receiptLineId: l.purchaseReceiptLineId,
            productId: l.productId,
            code: l.code,
            name: l.name,
            remaining: l.remaining,
            qty: '',
            price: l.returnPrice ?? '',
            serialTracked: l.isSerialTracked,
            conv: l.conversionValue,
          })),
        )
      })
      .catch(setErr)
  }, [receiptId])
  const body = useMemo(
    () => ({
      purchaseReceiptId: ret?.receipt.id ?? null,
      supplierId: ret ? null : (supplier?.id ?? null),
      warehouseId: ret ? ret.receipt.warehouseId : whId || null,
      lines: lines
        .filter((l) => toD(l.qty || '0').gt(0))
        .map((l) =>
          l.receiptLineId
            ? {
                purchaseReceiptLineId: l.receiptLineId,
                qty: l.qty,
                returnPrice: l.price || null,
                ...(l.serials?.length ? { serials: l.serials } : {}),
              }
            : {
                productId: l.productId,
                qty: l.qty,
                returnPrice: l.price || null,
                ...(l.serials?.length ? { serials: l.serials } : {}),
              },
        ),
      refundableCosts: costs || null,
      supplierPaid: paid && toD(paid).gt(0) ? { amount: paid, fundId } : null,
    }),
    [ret, supplier, whId, lines, costs, paid, fundId],
  )
  useEffect(() => {
    setPv(null)
    if (!body.lines.length || (!ret && !supplier)) return
    const t = setTimeout(
      () =>
        api.post<PrPreview>('/api/v1/purchasing/purchase-returns/preview', body).then(setPv).catch(setErr),
      250,
    )
    return () => clearTimeout(t)
  }, [body, ret, supplier])
  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api.command<PostResultDto>('/api/v1/purchasing/purchase-returns', body, key)
      toast.success(`Đã lập phiếu ${r.code}`)
      nav('/purchase-returns')
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="k-page">
      <PageHeader
        title="Trả hàng nhập"
        actions={<Button onClick={() => nav('/purchase-returns')}>Quay lại</Button>}
      />
      <ErrorBanner error={err} />
      {ret ? (
        <p>
          Theo phiếu nhập <b>{ret.receipt.code}</b>
        </p>
      ) : (
        <div style={{ display: 'flex', gap: 16, marginBottom: 12 }}>
          <div style={{ width: 320 }}>
            {supplier ? (
              <span>
                NCC: <b>{supplier.name}</b>{' '}
                <Button size="sm" onClick={() => setSupplier(null)}>
                  Đổi
                </Button>
              </span>
            ) : (
              <SearchSuggest<SupplierDto>
                ariaLabel="Tìm nhà cung cấp"
                placeholder="Nhà cung cấp"
                load={(q) =>
                  api
                    .get<Page<SupplierDto>>('/api/v1/partners/suppliers', {
                      q,
                      status: 'ACTIVE',
                      limit: '20',
                    })
                    .then((r) => r.items)
                }
                onPick={(x) => setSupplier({ id: x.id, name: x.name })}
                itemKey={(x) => x.id}
                renderItem={(x) => (
                  <span>
                    <b>{x.code}</b> {x.name}
                  </span>
                )}
              />
            )}
          </div>
          {warehouses.length > 1 && (
            <div style={{ width: 220 }}>
              <SelectField
                label="Kho trả"
                value={whId}
                onChange={setWhId}
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </div>
          )}
          <div style={{ width: 320 }}>
            <SearchSuggest<ProductLookupDto>
              ariaLabel="Tìm hàng trả"
              placeholder="Mã / tên / mã vạch"
              load={(q) =>
                api
                  .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
                  .then((r) => r.items.filter((p) => p.type === 'GOODS'))
              }
              onPick={(p) =>
                setLines((x) => [
                  ...x,
                  {
                    key: crypto.randomUUID(),
                    productId: p.id,
                    code: p.code,
                    name: p.fullName,
                    qty: '1',
                    price: '',
                    serialTracked: p.isSerialTracked,
                    conv: p.conversionValue,
                  },
                ])
              }
              itemKey={(p) => p.id}
              renderItem={(p) => (
                <span>
                  <b>{p.code}</b> {p.fullName}
                </span>
              )}
            />
          </div>
        </div>
      )}
      <table className="k-table">
        <thead>
          <tr>
            <th>Mã hàng</th>
            <th>Tên hàng</th>
            {ret && <th className="k-num">Còn trả được</th>}
            <th className="k-num">SL trả</th>
            <th className="k-num">Giá trả</th>
            <th className="k-num">Giá trị trả</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const pl = pv?.lines.find((x) => x.productId === l.productId)
            return (
              <tr key={l.key}>
                <td>{l.code}</td>
                <td>
                  {l.name}
                  {serialOn && l.serialTracked && (
                    <SerialBox
                      label={`Serial/IMEI ${l.code}`}
                      serials={l.serials ?? []}
                      onChange={(next) =>
                        setLines((x) =>
                          x.map((y, j) =>
                            j === i
                              ? {
                                  ...y,
                                  serials: next,
                                  ...(next.length && toD(y.conv || '0').eq(1)
                                    ? { qty: String(next.length) }
                                    : {}),
                                }
                              : y,
                          ),
                        )
                      }
                    />
                  )}
                </td>
                {ret && <td className="k-num">{formatQty(l.remaining ?? '')}</td>}
                <td className="k-num">
                  <QtyInput
                    aria-label={`SL trả ${l.code}`}
                    value={l.qty}
                    onChange={(v) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: v } : y)))}
                    style={{ width: 90 }}
                  />
                </td>
                <td className="k-num">
                  <PriceInput
                    aria-label={`Giá trả ${l.code}`}
                    value={l.price}
                    placeholder={pl ? formatMoney(pl.returnPrice) : 'giá vốn'}
                    onChange={(v) => setLines((x) => x.map((y, j) => (j === i ? { ...y, price: v } : y)))}
                    style={{ width: 110 }}
                  />
                </td>
                <td className="k-num">{pl ? formatMoney(pl.returnValue) : ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div style={{ maxWidth: 420, marginLeft: 'auto', display: 'grid', gap: 8 }}>
        <div className="k-row-between">
          <span>Giá trị trả</span>
          <b>{formatMoney(pv?.totalReturn ?? '0')}</b>
        </div>
        <div className="k-row-between">
          <span>Chi phí nhập hoàn lại</span>
          <MoneyInput
            aria-label="Chi phí hoàn"
            value={costs}
            placeholder={formatMoney(pv?.refundableCosts ?? '0')}
            onChange={setCosts}
            style={{ width: 140 }}
          />
        </div>
        <div className="k-row-between">
          <span>Tiền NCC trả</span>
          <select
            className="k-select"
            aria-label="Quỹ nhận"
            value={fundId}
            onChange={(e) => setFundId(e.target.value)}
          >
            {funds.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <MoneyInput aria-label="Tiền NCC trả" value={paid} onChange={setPaid} style={{ width: 140 }} />
        </div>
        <div className="k-row-between">
          <span>Công nợ NCC thay đổi</span>
          <b data-testid="pr-debt">{formatMoney(pv?.debtChange ?? '0')}</b>
        </div>
        <Button variant="primary" disabled={busy || !pv} onClick={() => void submit()}>
          Trả hàng nhập
        </Button>
        {!pv && (
          <span data-testid="pr-hint" style={{ textAlign: 'right', color: 'var(--k-muted)', fontSize: 13 }}>
            {!ret && !supplier
              ? 'Chọn nhà cung cấp'
              : !lines.length
                ? 'Thêm hàng cần trả'
                : !body.lines.length
                  ? 'Nhập SL trả'
                  : 'Đang tính tiền trả…'}
          </span>
        )}
      </div>
    </div>
  )
}
