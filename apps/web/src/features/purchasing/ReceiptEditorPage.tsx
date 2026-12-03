/**
 * Lập / sửa phiếu nhập (S09): chọn kho, NCC, quét / tìm hàng, SL, đơn giá, giảm giá dòng (VNĐ / %), giảm giá phiếu,
 * chi phí nhập, tiền trả NCC. Tổng tiền do máy chủ tính (xem trước) — màn hình không tự cộng tiền.
 * /purchase-receipts/new · /purchase-receipts/:id/edit (phiếu tạm: sửa; phiếu đã nhập: "Mở phiếu" — giữ mã, tăng phiên bản).
 */
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import type {
  FundDto,
  Page,
  PostResultDto,
  ProductDto,
  ProductLookupDto,
  PurchaseCostTypeDto,
  PurchaseReceiptDto,
  ReceiptPreviewDto,
  SupplierDto,
  WarehouseDto,
} from '@kiot/api-client'
import {
  Button,
  Card,
  ErrorBanner,
  Field,
  MoneyInput,
  PageHeader,
  PercentInput,
  PriceInput,
  QtyInput,
  SearchSuggest,
  SelectField,
  TextField,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { toD } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

interface Line {
  key: string
  productId: string
  code: string
  name: string
  unitName: string
  qty: string
  unitPrice: string
  discMode: 'VND' | 'PCT'
  disc: string
}
interface CostRow {
  costTypeId: string
  name: string
  kind: 'SUPPLIER' | 'OTHER'
  on: boolean
  mode: 'VND' | 'PCT'
  value: string
}

const loadProducts = (q: string) =>
  api
    .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
    .then((r) => r.items.filter((p) => p.type === 'GOODS'))
const loadSuppliers = (q: string) =>
  api
    .get<Page<SupplierDto>>('/api/v1/partners/suppliers', { q, status: 'ACTIVE', limit: '20' })
    .then((r) => r.items)

export function ReceiptEditorPage() {
  const { id } = useParams()
  const nav = useNavigate()
  const s = useSession()
  const toast = useToast()
  const [orig, setOrig] = useState<PurchaseReceiptDto | null>(null)
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [funds, setFunds] = useState<FundDto[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [supplier, setSupplier] = useState<{ id: string; code: string; name: string; debt?: string } | null>(
    null,
  )
  const [lines, setLines] = useState<Line[]>([])
  const [discMode, setDiscMode] = useState<'VND' | 'PCT'>('VND')
  const [disc, setDisc] = useState('')
  const [costs, setCosts] = useState<CostRow[]>([])
  const [paid, setPaid] = useState('')
  const [fundId, setFundId] = useState('')
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<ReceiptPreviewDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(crypto.randomUUID())
  /** S21: updatedAt lúc mở phiếu tạm — máy chủ báo khi người khác vừa lưu phiếu (VERSION_CONFLICT). */
  const verRef = useRef<string | null>(null)
  const mode: 'new' | 'draft' | 'reopen' = !id ? 'new' : orig?.status === 'DRAFT' ? 'draft' : 'reopen'

  useEffect(() => {
    void (async () => {
      try {
        const [w, f, ct] = await Promise.all([
          api.get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses'),
          api.get<{ items: FundDto[] }>('/api/v1/cashbook/funds'),
          api.get<{ items: PurchaseCostTypeDto[] }>('/api/v1/purchasing/cost-types'),
        ])
        const ws = w.items.filter((x) => x.branchId === s.branchId && x.status === 'ACTIVE')
        setWarehouses(ws)
        const fs = f.items.filter((x) => x.status === 'ACTIVE')
        setFunds(fs)
        setFundId(fs.find((x) => x.type === 'CASH')?.id ?? fs[0]?.id ?? '')
        let rows: CostRow[] = ct.items.map((c) => ({
          costTypeId: c.id,
          name: c.name,
          kind: c.kind,
          on: !id && c.autoApply,
          mode: c.valueRatio !== null ? 'PCT' : 'VND',
          value: c.valueRatio ?? c.value ?? '',
        }))
        if (id) {
          const r = await api.get<PurchaseReceiptDto>(`/api/v1/purchasing/purchase-receipts/${id}`)
          setOrig(r)
          verRef.current = r.updatedAt
          setWarehouseId(r.warehouseId)
          setSupplier(r.supplier)
          setNote(r.note ?? '')
          setLines(
            r.lines.map((l) => ({
              key: l.id,
              productId: l.productId,
              code: l.productCode,
              name: l.productName,
              unitName: l.unitName,
              qty: l.qty,
              unitPrice: l.unitPrice,
              discMode: l.lineDiscountRatio !== null ? 'PCT' : 'VND',
              disc: l.lineDiscountRatio ?? (l.lineDiscount === '0' ? '' : l.lineDiscount),
            })),
          )
          if (r.discountRatio !== null) {
            setDiscMode('PCT')
            setDisc(r.discountRatio)
          } else setDisc(r.totals.discount === '0' ? '' : r.totals.discount)
          setPaid(r.totals.paid === '0' ? '' : r.totals.paid)
          if (r.paidFundId) setFundId(r.paidFundId)
          rows = rows.map((c) => {
            const u = r.costs.find((x) => x.costTypeId === c.costTypeId)
            return u
              ? {
                  ...c,
                  on: true,
                  mode: u.valueRatio !== null ? 'PCT' : 'VND',
                  value: u.valueRatio ?? u.value,
                }
              : c
          })
        } else setWarehouseId(ws.find((x) => x.isDefault)?.id ?? ws[0]?.id ?? '')
        setCosts(rows)
      } catch (e) {
        setErr(e)
      }
    })()
  }, [id, s.branchId])

  const body = useMemo(
    () => ({
      warehouseId,
      supplierId: supplier?.id ?? null,
      note: note.trim() || null,
      lines: lines
        .filter((l) => l.qty)
        .map((l) => ({
          productId: l.productId,
          qty: l.qty,
          unitPrice: l.unitPrice || '0',
          ...(l.disc
            ? l.discMode === 'PCT'
              ? { lineDiscountRatio: l.disc }
              : { lineDiscount: l.disc }
            : {}),
        })),
      ...(disc ? (discMode === 'PCT' ? { discountRatio: disc } : { discount: disc }) : {}),
      costs: costs
        .filter((c) => c.on && c.value)
        .map((c) =>
          c.mode === 'PCT'
            ? { costTypeId: c.costTypeId, valueRatio: c.value }
            : { costTypeId: c.costTypeId, value: c.value },
        ),
      payment: paid && paid !== '0' && fundId ? { amount: paid, fundId } : null,
    }),
    [warehouseId, supplier, note, lines, disc, discMode, costs, paid, fundId],
  )

  useEffect(() => {
    if (!warehouseId || !body.lines.length) return setPreview(null)
    const t = setTimeout(() => {
      api
        .post<ReceiptPreviewDto>('/api/v1/purchasing/purchase-receipts/preview', body)
        .then((p) => {
          setPreview(p)
          setErr(null)
        })
        .catch(setErr)
    }, 300)
    return () => clearTimeout(t)
  }, [body])

  const addProduct = useCallback((p: ProductLookupDto) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id)
      if (i >= 0) {
        const n = [...ls]
        const cur = n[i]!
        // quét lại cùng hàng → +1
        n[i] = {
          ...cur,
          qty: toD(cur.qty || '0')
            .plus(1)
            .toString(),
        }
        return n
      }
      return [
        ...ls,
        {
          key: crypto.randomUUID(),
          productId: p.id,
          code: p.code,
          name: p.fullName,
          unitName: p.unitName,
          qty: '1',
          unitPrice: '',
          discMode: 'VND',
          disc: '',
        },
      ]
    })
  }, [])
  // Vòng 5 (KV-022): "Nhập hàng" từ chi tiết hàng hóa → phiếu mới có sẵn hàng đó (`?productId=`).
  useEffect(() => {
    const pid = !id ? new URLSearchParams(window.location.search).get('productId') : null
    if (!pid) return
    void api
      .get<ProductDto>(`/api/v1/catalog/products/${pid}`)
      .then((p) =>
        addProduct({
          id: p.id,
          code: p.code,
          fullName: p.fullName,
          unitName: p.unitName,
        } as ProductLookupDto),
      )
      .catch(setErr)
  }, [id, addProduct])
  const setLine = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const go = async (action: 'draft' | 'complete') => {
    setBusy(true)
    setErr(null)
    try {
      let r: PostResultDto
      if (mode === 'new')
        r = await api.command<PostResultDto>(
          '/api/v1/purchasing/purchase-receipts',
          { ...body, action },
          keyRef.current,
        )
      else if (mode === 'draft') {
        r = await api.put<PostResultDto>(`/api/v1/purchasing/purchase-receipts/${id}`, body, {
          headers: verRef.current ? { 'If-Match': verRef.current } : {},
        })
        verRef.current = r.updatedAt ?? verRef.current
        if (action === 'complete')
          r = await api.command<PostResultDto>(
            `/api/v1/purchasing/purchase-receipts/${id}/complete`,
            {},
            keyRef.current,
          )
      } else
        r = await api.command<PostResultDto>(
          `/api/v1/purchasing/purchase-receipts/${id}/replace`,
          body,
          keyRef.current,
        )
      toast.success(
        r.status === 'DRAFT'
          ? `Đã lưu tạm ${r.code}`
          : mode === 'reopen'
            ? `Đã lưu ${r.code} (phiên bản ${r.version})`
            : `Đã nhập hàng ${r.code}`,
      )
      nav('/purchase-receipts')
    } catch (e) {
      keyRef.current = crypto.randomUUID()
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  // dòng xem trước theo đúng thứ tự dòng đã gửi (dòng chưa nhập SL không gửi)
  const sentKeys = lines.filter((l) => l.qty).map((l) => l.key)
  const pl = (key: string) => {
    const i = sentKeys.indexOf(key)
    return i >= 0 ? preview?.lines[i] : undefined
  }
  const t = preview?.totals
  const title =
    mode === 'new'
      ? 'Nhập hàng'
      : mode === 'draft'
        ? `Phiếu tạm ${orig?.code ?? ''}`
        : `Mở phiếu ${orig?.code ?? ''}`
  return (
    <div className="k-page">
      <PageHeader
        title={title}
        actions={<Button onClick={() => nav('/purchase-receipts')}>Quay lại</Button>}
      />
      <ErrorBanner error={err} />
      <div
        style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 12, alignItems: 'start' }}
      >
        <div>
          <div style={{ display: 'flex', gap: 12, marginBottom: 8 }}>
            <div style={{ flex: 1 }}>
              <Field label="Tìm hàng (mã, tên, mã vạch)">
                <SearchSuggest<ProductLookupDto>
                  ariaLabel="Tìm hàng nhập"
                  placeholder="Gõ hoặc quét mã vạch…"
                  load={loadProducts}
                  onPick={addProduct}
                  itemKey={(p) => p.id}
                  renderItem={(p) => (
                    <span>
                      <b>{p.code}</b> {p.fullName} <span className="k-muted">({p.unitName})</span>
                    </span>
                  )}
                />
              </Field>
            </div>
            <div style={{ width: 220 }}>
              <SelectField
                label="Kho nhập"
                value={warehouseId}
                onChange={setWarehouseId}
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="k-table" aria-label="Dòng hàng">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Mã hàng</th>
                  <th>Tên hàng</th>
                  <th>ĐVT</th>
                  <th className="k-num">Số lượng</th>
                  <th className="k-num">Đơn giá</th>
                  <th className="k-num">Giảm giá</th>
                  <th className="k-num">Thành tiền</th>
                  {s.can('cost.view') && <th className="k-num">Giá vốn mới</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const p = pl(l.key)
                  return (
                    <tr key={l.key}>
                      <td>{i + 1}</td>
                      <td>{l.code}</td>
                      <td>{l.name}</td>
                      <td>{l.unitName}</td>
                      <td className="k-num" style={{ width: 100, maxWidth: 100 }}>
                        <QtyInput
                          style={{ width: '100%' }}
                          aria-label={`SL ${l.code}`}
                          value={l.qty}
                          onChange={(v) => setLine(l.key, { qty: v })}
                        />
                      </td>
                      <td className="k-num" style={{ width: 120, maxWidth: 120 }}>
                        <PriceInput
                          style={{ width: '100%' }}
                          aria-label={`Đơn giá ${l.code}`}
                          value={l.unitPrice}
                          onChange={(v) => setLine(l.key, { unitPrice: v })}
                        />
                      </td>
                      <td className="k-num" style={{ width: 140, maxWidth: 140 }}>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {l.discMode === 'PCT' ? (
                            <PercentInput
                              style={{ width: '100%' }}
                              aria-label={`Giảm % ${l.code}`}
                              value={l.disc}
                              onChange={(v) => setLine(l.key, { disc: v })}
                            />
                          ) : (
                            <MoneyInput
                              style={{ width: '100%' }}
                              aria-label={`Giảm ${l.code}`}
                              value={l.disc}
                              onChange={(v) => setLine(l.key, { disc: v })}
                            />
                          )}
                          <button
                            className="k-btn k-btn--ghost k-btn--sm"
                            title="Đổi VNĐ / %"
                            onClick={() =>
                              setLine(l.key, { discMode: l.discMode === 'PCT' ? 'VND' : 'PCT', disc: '' })
                            }
                          >
                            {l.discMode === 'PCT' ? '%' : 'đ'}
                          </button>
                        </div>
                      </td>
                      <td className="k-num">{p ? formatMoney(toNet(p.lineAmount, p.lineDiscount)) : '—'}</td>
                      {s.can('cost.view') && (
                        <td className="k-num">{p?.expectedCost ? formatMoney(p.expectedCost) : ''}</td>
                      )}
                      <td>
                        <button
                          className="k-btn k-btn--ghost k-btn--sm"
                          aria-label={`Bỏ ${l.code}`}
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  )
                })}
                {!lines.length && (
                  <tr>
                    <td colSpan={10} className="k-muted" style={{ textAlign: 'center', padding: 24 }}>
                      Chưa có hàng — tìm hoặc quét mã vạch ở ô trên
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="k-muted">{lines.length} dòng hàng</p>
        </div>
        <Card>
          <Field label="Nhà cung cấp">
            {supplier ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <b style={{ flex: 1 }}>
                  {supplier.code} — {supplier.name}
                </b>
                {mode !== 'reopen' || !orig?.supplier ? (
                  <button
                    className="k-btn k-btn--ghost k-btn--sm"
                    aria-label="Bỏ NCC"
                    onClick={() => setSupplier(null)}
                  >
                    ✕
                  </button>
                ) : null}
              </div>
            ) : (
              <SearchSuggest<SupplierDto>
                ariaLabel="Tìm nhà cung cấp"
                placeholder="Tìm NCC theo tên, mã, SĐT"
                load={loadSuppliers}
                onPick={(x) => setSupplier({ id: x.id, code: x.code, name: x.name, debt: x.debt })}
                itemKey={(x) => x.id}
                renderItem={(x) => (
                  <span>
                    <b>{x.code}</b> {x.name} <span className="k-muted">{x.phone}</span>
                  </span>
                )}
              />
            )}
          </Field>
          <SumRow label="Tổng tiền hàng" testId="total-goods">
            {formatMoney(t?.totalGoods ?? '0')}
          </SumRow>
          <SumRow
            label={
              <>
                Giảm giá{' '}
                <button
                  className="k-btn k-btn--ghost k-btn--sm"
                  title="Đổi VNĐ / %"
                  onClick={() => {
                    setDiscMode(discMode === 'PCT' ? 'VND' : 'PCT')
                    setDisc('')
                  }}
                >
                  {discMode === 'PCT' ? '%' : 'đ'}
                </button>
              </>
            }
          >
            {discMode === 'PCT' ? (
              <PercentInput
                style={{ width: '100%' }}
                aria-label="Giảm giá phiếu %"
                value={disc}
                onChange={setDisc}
              />
            ) : (
              <MoneyInput
                style={{ width: '100%' }}
                aria-label="Giảm giá phiếu"
                value={disc}
                onChange={setDisc}
              />
            )}
          </SumRow>
          {costs.map((c) => (
            <SumRow
              key={c.costTypeId}
              label={
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={c.on}
                    onChange={(e) =>
                      setCosts((cs) =>
                        cs.map((x) => (x.costTypeId === c.costTypeId ? { ...x, on: e.target.checked } : x)),
                      )
                    }
                  />
                  {c.name} {c.kind === 'OTHER' && <span className="k-muted">(bên khác)</span>}
                </label>
              }
            >
              {c.on &&
                (c.mode === 'PCT' ? (
                  <PercentInput
                    style={{ width: '100%' }}
                    aria-label={`${c.name} %`}
                    value={c.value}
                    onChange={(v) =>
                      setCosts((cs) =>
                        cs.map((x) => (x.costTypeId === c.costTypeId ? { ...x, value: v } : x)),
                      )
                    }
                  />
                ) : (
                  <MoneyInput
                    style={{ width: '100%' }}
                    aria-label={c.name}
                    value={c.value}
                    onChange={(v) =>
                      setCosts((cs) =>
                        cs.map((x) => (x.costTypeId === c.costTypeId ? { ...x, value: v } : x)),
                      )
                    }
                  />
                ))}
            </SumRow>
          ))}
          <SumRow label={<b>Cần trả NCC</b>} testId="total-payable">
            <b>{formatMoney(t?.totalPayable ?? '0')}</b>
          </SumRow>
          <SumRow label="Tiền trả NCC">
            <MoneyInput style={{ width: '100%' }} aria-label="Tiền trả NCC" value={paid} onChange={setPaid} />
          </SumRow>
          {paid && paid !== '0' && (
            <SumRow label="Trả từ quỹ">
              <select
                className="k-select"
                aria-label="Quỹ trả"
                value={fundId}
                onChange={(e) => setFundId(e.target.value)}
                style={{ width: '100%' }}
              >
                {funds.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </SumRow>
          )}
          <SumRow label="Tính vào công nợ" testId="total-debt">
            {formatMoney(t?.debt ?? '0')}
          </SumRow>
          <TextField label="Ghi chú" value={note} onChange={setNote} />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            {mode !== 'reopen' && (
              <Button disabled={busy || !body.lines.length || !warehouseId} onClick={() => void go('draft')}>
                Lưu tạm
              </Button>
            )}
            <Button
              variant="primary"
              disabled={busy || !body.lines.length || !warehouseId}
              onClick={() => void go('complete')}
            >
              {mode === 'reopen' ? 'Lưu phiếu' : 'Hoàn thành'}
            </Button>
          </div>
          {mode === 'reopen' && (
            <p className="k-muted">
              Lưu = đảo bản cũ và ghi bản mới tại thời điểm này; mã phiếu giữ nguyên, tăng phiên bản.
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}

/** Thành tiền sau giảm giá dòng (máy chủ đã tính). */
const toNet = (lineAmount: string, lineDiscount: string): string =>
  toD(lineAmount).minus(lineDiscount).toString()

/** 1 dòng ở khung tổng tiền: nhãn bên trái, giá trị / ô nhập bên phải. */
function SumRow({ label, children, testId }: { label: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        padding: '6px 0',
        borderBottom: '1px solid var(--k-border)',
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
      <span style={{ width: 150, textAlign: 'right' }} data-testid={testId}>
        {children}
      </span>
    </div>
  )
}
