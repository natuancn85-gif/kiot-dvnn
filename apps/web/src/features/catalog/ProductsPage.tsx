import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import type {
  CategoryNode,
  ImportResultDto,
  NamedDto,
  Page,
  ProductDto,
  StockCardRowDto,
  StockRowDto,
} from '@kiot/api-client'
import {
  DateInput,
  MultiSelect,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  StatusBadge,
  Tabs,
  errorText,
  formatDateTime,
  formatMoney,
  formatQty,
  useToast,
} from '@kiot/ui'
import { toD } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { useShelfOptions } from '../../lib/filter-options'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { DOC_TYPES } from '../inventory/types'
import { LabelPrintDialog } from './LabelPrintDialog'
import { ProductForm } from './ProductForm'
import { SerialTab } from './SerialTab'
import { loadCategories, saveBlob } from './shared'

function CategoryTree({
  value,
  onChange,
  onChanged,
}: {
  value: string
  onChange: (id: string) => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [tree, setTree] = useState<CategoryNode[]>([])
  // Vòng 5 (KV-019): cây gọn như KiotViet — chỉ mở nhánh đang chọn / bấm ▸, ô tìm nhóm; nút sửa chỉ hiện ở nhóm đang chọn.
  const [openIds, setOpenIds] = useState<Set<string>>(new Set())
  const [find, setFind] = useState('')
  const load = () => loadCategories().then(setTree)
  useEffect(() => {
    void load()
  }, [])
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await load()
      onChanged()
    } catch (e) {
      toast.error(e)
    }
  }
  const fold = (x: string) =>
    x
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
  const term = fold(find.trim())
  const matches = (n: CategoryNode): boolean =>
    !term || fold(n.name).includes(term) || n.children.some(matches)
  const toggle = (id: string) =>
    setOpenIds((x) => {
      const n = new Set(x)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const render = (nodes: CategoryNode[]) => (
    <ul style={{ listStyle: 'none', margin: 0, paddingLeft: 12 }}>
      {nodes.filter(matches).map((n) => (
        <li key={n.id}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {n.children.length > 0 ? (
              <button
                className="k-btn k-btn--ghost k-btn--sm"
                aria-label={openIds.has(n.id) || term ? `Thu gọn ${n.name}` : `Mở ${n.name}`}
                style={{ flex: '0 0 22px', width: 22, padding: 0, justifyContent: 'center' }}
                onClick={() => toggle(n.id)}
              >
                {openIds.has(n.id) || term ? '▾' : '▸'}
              </button>
            ) : (
              <span style={{ flex: '0 0 22px' }} />
            )}
            <button
              className="k-btn k-btn--ghost k-btn--sm"
              style={{
                fontWeight: value === n.id ? 700 : 400,
                color: value === n.id ? 'var(--k-primary)' : undefined,
              }}
              onClick={() => onChange(n.id)}
            >
              {n.name} <span className="k-muted">({n.productCount})</span>
            </button>
            {s.can('catalog.category.update') && value === n.id && (
              <span style={{ marginLeft: 'auto', display: 'flex' }}>
                {n.level < 3 && s.can('catalog.category.create') && (
                  <button
                    className="k-btn k-btn--ghost k-btn--sm"
                    title="Thêm nhóm con"
                    onClick={() => {
                      const name = window.prompt(`Nhóm con của "${n.name}"`)
                      if (name)
                        void act(() => api.post('/api/v1/catalog/categories', { name, parentId: n.id }))
                    }}
                  >
                    +
                  </button>
                )}
                <button
                  className="k-btn k-btn--ghost k-btn--sm"
                  title="Đổi tên"
                  onClick={() => {
                    const name = window.prompt('Tên mới', n.name)
                    if (name)
                      void act(() =>
                        api.put(`/api/v1/catalog/categories/${n.id}`, { name, parentId: n.parentId }),
                      )
                  }}
                >
                  ✎
                </button>
                {s.can('catalog.category.delete') && (
                  <button
                    className="k-btn k-btn--ghost k-btn--sm"
                    title="Xóa (chỉ nhóm rỗng)"
                    onClick={() =>
                      window.confirm(`Xóa nhóm "${n.name}"?`) &&
                      void act(() => api.del(`/api/v1/catalog/categories/${n.id}`))
                    }
                  >
                    ✕
                  </button>
                )}
              </span>
            )}
          </div>
          {n.children.length > 0 && (openIds.has(n.id) || !!term) && render(n.children)}
        </li>
      ))}
    </ul>
  )
  return (
    <div className="k-card" style={{ padding: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
        <b style={{ flex: 1 }}>Nhóm hàng</b>
        {s.can('catalog.category.create') && (
          <Button
            size="sm"
            onClick={() => {
              const name = window.prompt('Tên nhóm hàng')
              if (name) void act(() => api.post('/api/v1/catalog/categories', { name }))
            }}
          >
            +
          </Button>
        )}
      </div>
      <input
        className="k-input"
        placeholder="Tìm nhóm hàng"
        aria-label="Tìm nhóm hàng"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        style={{ width: '100%', marginBottom: 6 }}
      />
      <button
        className="k-btn k-btn--ghost k-btn--sm"
        style={{ fontWeight: value === '' ? 700 : 400 }}
        onClick={() => onChange('')}
      >
        Tất cả
      </button>
      <div style={{ maxHeight: 420, overflowY: 'auto' }}>{render(tree)}</div>
    </div>
  )
}

function ProductDetail({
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
  const nav = useNavigate()
  const [p, setP] = useState<ProductDto | null>(null)
  const [copying, setCopying] = useState(false)
  const [labels, setLabels] = useState(false)
  const [tab, setTab] = useState<'info' | 'stock' | 'card' | 'serial'>('info')
  const [stock, setStock] = useState<StockRowDto[]>([])
  const [card, setCard] = useState<StockCardRowDto[]>([])
  const [edit, setEdit] = useState(false)
  const [confirm, setConfirm] = useState<'delete' | 'deactivate' | 'deactivate-branch' | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const load = async (pid: string) => setP(await api.get<ProductDto>(`/api/v1/catalog/products/${pid}`))
  useEffect(() => {
    setErr(null)
    setTab('info')
    if (id) void load(id).catch(setErr)
    else setP(null)
  }, [id])
  useEffect(() => {
    if (!id) return
    if (tab === 'stock')
      void api
        .get<{ items: StockRowDto[] }>(`/api/v1/catalog/products/${id}/stock`)
        .then((r) => setStock(r.items))
        .catch(setErr)
    if (tab === 'card')
      void api
        .get<Page<StockCardRowDto>>(`/api/v1/catalog/products/${id}/stock-card`)
        .then((r) => setCard(r.items))
        .catch(setErr)
  }, [tab, id])
  if (!id) return null
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn()
      toast.success(msg)
      onChanged()
      await load(id).catch(() => onClose())
    } catch (e) {
      setErr(e)
    }
  }
  const inBranch = p && s.branchId && p.inactiveBranchIds.includes(s.branchId)
  return (
    <Modal open wide title={p ? `${p.code} — ${p.fullName}` : 'Hàng hóa'} onClose={onClose}>
      <ErrorBanner error={err} />
      {p && (
        <>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'info', label: 'Thông tin' },
              { key: 'stock', label: 'Tồn kho' },
              ...(s.can('inventory.stock.view') ? [{ key: 'card' as const, label: 'Thẻ kho' }] : []),
              ...(p.isSerialTracked && !p.masterUnitId
                ? [{ key: 'serial' as const, label: 'Serial/IMEI' }]
                : []),
            ]}
          />
          {tab === 'info' && (
            <div>
              <table className="k-table">
                <tbody>
                  <tr>
                    <th>Nhóm hàng</th>
                    <td>{p.categoryName}</td>
                    <th>Thương hiệu</th>
                    <td>{p.brandName}</td>
                  </tr>
                  <tr>
                    <th>Loại</th>
                    <td>
                      {p.type === 'SERVICE'
                        ? 'Dịch vụ'
                        : p.type === 'COMBO'
                          ? 'Combo – đóng gói'
                          : 'Hàng hóa'}
                    </td>
                    <th>Trạng thái</th>
                    <td>
                      <StatusBadge status={p.status} />{' '}
                      {inBranch && <Badge tone="danger">Ngừng ở chi nhánh này</Badge>}
                    </td>
                  </tr>
                  <tr>
                    <th>Mã vạch</th>
                    <td>{[p.barcode, ...p.barcodes].filter(Boolean).join(', ')}</td>
                    <th>Giá bán</th>
                    <td>
                      {formatMoney(p.basePrice)} / {p.unitName}
                    </td>
                  </tr>
                  <tr>
                    <th>Tồn (chi nhánh)</th>
                    <td>
                      {formatQty(p.onHand)} {p.unitName}
                    </td>
                    <th>Giá vốn</th>
                    <td>{p.cost !== undefined ? formatMoney(p.cost) : '—'}</td>
                  </tr>
                  <tr>
                    <th>Định mức tồn</th>
                    <td>
                      {p.minQty || p.maxQty
                        ? `${p.minQty ? formatQty(p.minQty) : '0'} – ${p.maxQty ? formatQty(p.maxQty) : '∞'}`
                        : '—'}
                    </td>
                    <th>Bán trực tiếp</th>
                    <td>{p.allowsSale ? 'Có' : 'Không'}</td>
                  </tr>
                  {p.description && (
                    <tr>
                      <th>Mô tả</th>
                      <td colSpan={3} style={{ whiteSpace: 'pre-wrap' }}>
                        {p.description}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {p.units.length > 0 && (
                <>
                  <h4>Đơn vị quy đổi</h4>
                  <table className="k-table">
                    <thead>
                      <tr>
                        <th>Mã</th>
                        <th>Đơn vị</th>
                        <th className="k-num">Quy đổi</th>
                        <th className="k-num">Giá bán</th>
                        <th>Mã vạch</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.units.map((u) => (
                        <tr key={u.id}>
                          <td>{u.code}</td>
                          <td>{u.unitName}</td>
                          <td className="k-num">
                            {formatQty(u.conversionValue)} {p.unitName}
                          </td>
                          <td className="k-num">{formatMoney(u.basePrice)}</td>
                          <td>{u.barcode}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  justifyContent: 'flex-end',
                  marginTop: 12,
                  flexWrap: 'wrap',
                }}
              >
                {s.can('catalog.product.create') && (
                  <Button
                    title="Tạo hàng mới từ hàng này (mã hàng, mã vạch để trống)"
                    onClick={() => setCopying(true)}
                  >
                    Sao chép
                  </Button>
                )}
                {s.can('catalog.product.print_label') && (
                  <Button onClick={() => setLabels(true)}>In tem mã</Button>
                )}
                {p.type === 'GOODS' && s.can('purchasing.receipt.create') && (
                  <Button onClick={() => nav(`/purchase-receipts/new?productId=${p.id}`)}>Nhập hàng</Button>
                )}
                {s.can('catalog.product.delete') && (
                  <Button variant="danger" onClick={() => setConfirm('delete')}>
                    Xóa
                  </Button>
                )}
                {s.can('catalog.product.update') && (
                  <>
                    {p.status === 'ACTIVE' ? (
                      <>
                        <Button
                          onClick={() =>
                            inBranch
                              ? act(
                                  () =>
                                    api.post(`/api/v1/catalog/products/${p.id}/activate`, {
                                      branchIds: [s.branchId],
                                    }),
                                  'Đã cho kinh doanh lại ở chi nhánh',
                                )
                              : setConfirm('deactivate-branch')
                          }
                        >
                          {inBranch ? 'Kinh doanh lại ở chi nhánh này' : 'Ngừng ở chi nhánh này'}
                        </Button>
                        <Button onClick={() => setConfirm('deactivate')}>Ngừng kinh doanh</Button>
                      </>
                    ) : (
                      <Button
                        onClick={() =>
                          act(
                            () => api.post(`/api/v1/catalog/products/${p.id}/activate`, {}),
                            'Đã cho kinh doanh',
                          )
                        }
                      >
                        Cho phép kinh doanh
                      </Button>
                    )}
                    <Button variant="primary" onClick={() => setEdit(true)}>
                      Sửa
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
          {tab === 'serial' && <SerialTab productId={p.id} onChanged={onChanged} />}
          {tab === 'stock' && <StockTab rows={stock} unit={p.masterUnitId ? 'đơn vị cơ bản' : p.unitName} />}
          {tab === 'card' && (
            <table className="k-table" aria-label="Thẻ kho">
              <thead>
                <tr>
                  <th>Chứng từ</th>
                  <th>Thời gian</th>
                  <th>Loại giao dịch</th>
                  <th className="k-num">Giá GD</th>
                  {card[0]?.unitCost !== undefined && <th className="k-num">Giá vốn</th>}
                  <th className="k-num">Số lượng</th>
                  <th className="k-num">Tồn cuối</th>
                  <th>Đối tác</th>
                </tr>
              </thead>
              <tbody>
                {card.map((r) => {
                  const t = DOC_TYPES[r.docType === 'HDO' ? 'HD' : r.docType]
                  const href = t?.open(r.docId, r.docCode)
                  return (
                    <tr key={r.id}>
                      <td>
                        {href ? (
                          <a
                            href={href}
                            onClick={(e) => {
                              e.preventDefault()
                              nav(href)
                            }}
                          >
                            {r.docCode}
                          </a>
                        ) : (
                          r.docCode
                        )}{' '}
                        {r.isReversal && <Badge tone="danger">Hủy</Badge>}
                      </td>
                      <td>{formatDateTime(r.txnTime)}</td>
                      <td>{t?.label ?? r.docType}</td>
                      <td className="k-num">{r.txnPrice != null ? formatMoney(r.txnPrice) : ''}</td>
                      {r.unitCost !== undefined && <td className="k-num">{formatMoney(r.unitCost)}</td>}
                      <td className="k-num">{formatQty(r.qtyChange)}</td>
                      <td className="k-num">{formatQty(r.onHandAfter)}</td>
                      <td>{r.partnerName ?? ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          <ProductForm
            open={copying}
            copyFrom={p}
            onClose={() => setCopying(false)}
            onSaved={(np, again) => {
              if (!again) setCopying(false)
              onChanged()
              if (!again) setP(np)
            }}
          />
          {labels && <LabelPrintDialog products={[p]} onClose={() => setLabels(false)} />}
          <ProductForm
            open={edit}
            product={p}
            onClose={() => setEdit(false)}
            onSaved={(np) => {
              setEdit(false)
              setP(np)
              onChanged()
            }}
          />
          <ConfirmDialog
            open={confirm !== null}
            danger
            title={
              confirm === 'delete'
                ? 'Xóa hàng hóa'
                : confirm === 'deactivate'
                  ? 'Ngừng kinh doanh toàn hệ thống'
                  : 'Ngừng kinh doanh ở chi nhánh này'
            }
            message={
              confirm === 'delete'
                ? 'Chỉ xóa được khi tồn = 0. Chứng từ cũ vẫn giữ, tên hàng hiện kèm {DEL}.'
                : 'Hàng bị ẩn khỏi màn hình bán và chứng từ mới; lịch sử giữ nguyên.'
            }
            onClose={() => setConfirm(null)}
            onConfirm={async () => {
              const c = confirm
              setConfirm(null)
              if (c === 'delete') {
                try {
                  await api.del(`/api/v1/catalog/products/${p.id}`)
                  toast.success('Đã xóa')
                  onChanged()
                  onClose()
                } catch (e) {
                  setErr(e)
                }
              } else
                await act(
                  () =>
                    api.post(
                      `/api/v1/catalog/products/${p.id}/deactivate`,
                      c === 'deactivate' ? {} : { branchIds: [s.branchId] },
                    ),
                  'Đã ngừng kinh doanh',
                )
            }}
          />
        </>
      )}
    </Modal>
  )
}

function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [mode, setMode] = useState<'STOP' | 'REPLACE_NAME'>('STOP')
  const [updateDesc, setUpdateDesc] = useState(true)
  const [err, setErr] = useState<unknown>(null)
  const [res, setRes] = useState<ImportResultDto | null>(null)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) {
      setFile(null)
      setErr(null)
      setRes(null)
    }
  }, [open])
  const errors = (
    (err as { details?: { errors?: { row: number; message: string }[] } } | null)?.details?.errors ?? []
  ).slice(0, 50)
  return (
    <Modal
      open={open}
      title="Nhập hàng hóa từ file Excel"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Đóng</Button>
          <Button
            variant="primary"
            disabled={!file || busy}
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                setRes(
                  await api.upload<ImportResultDto>('/api/v1/catalog/products/import', file!, file!.name, {
                    duplicate: mode,
                    updateDescription: String(updateDesc),
                  }),
                )
                onDone()
              } catch (e) {
                setErr(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            Nhập
          </Button>
        </>
      }
    >
      <p>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault()
            void saveBlob('/api/v1/catalog/products/import-template', 'mau-hang-hoa.xlsx')
          }}
        >
          Tải file mẫu
        </a>{' '}
        — điền rồi tải lên. Tồn đầu nhập bằng phiếu kiểm kho.
      </p>
      <input ref={ref} type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <div className="k-field" style={{ marginTop: 10 }}>
        <label>Trùng mã hàng / mã vạch nhưng khác tên</label>
        <label>
          <input type="radio" checked={mode === 'STOP'} onChange={() => setMode('STOP')} /> Báo lỗi và dừng
        </label>
        <label>
          <input type="radio" checked={mode === 'REPLACE_NAME'} onChange={() => setMode('REPLACE_NAME')} />{' '}
          Thay tên cũ bằng tên mới
        </label>
      </div>
      <div className="k-field">
        <label>Cập nhật mô tả của hàng đã có?</label>
        <label>
          <input type="radio" checked={updateDesc} onChange={() => setUpdateDesc(true)} /> Có
        </label>
        <label>
          <input type="radio" checked={!updateDesc} onChange={() => setUpdateDesc(false)} /> Không (giữ mô tả
          cũ)
        </label>
      </div>
      <ErrorBanner error={err}>
        {errors.length > 0 && (
          <ul>
            {errors.map((x) => (
              <li key={x.row + x.message}>
                Dòng {x.row}: {x.message}
              </li>
            ))}
          </ul>
        )}
      </ErrorBanner>
      {res && (
        <div className="k-alert k-alert--info">
          Đã nhập {res.rows} dòng: thêm mới {res.created}, cập nhật {res.updated}.
        </div>
      )}
    </Modal>
  )
}

/** Cột bảng → tham số `sort` của API (vòng 5). */
const SORT_PARAM: Record<string, string> = {
  code: 'code',
  fullName: 'name',
  basePrice: 'price',
  createdAt: 'created',
}

type BulkAct = 'deactivate' | 'activate' | 'category' | 'brand' | 'delete'
const BULK_LABEL: Record<BulkAct, string> = {
  deactivate: 'Ngừng kinh doanh',
  activate: 'Cho kinh doanh',
  category: 'Đổi nhóm hàng',
  brand: 'Đổi thương hiệu',
  delete: 'Xóa hàng',
}

/** KV-041: thao tác cho nhiều hàng đã tick (Ngừng / cho kinh doanh, Đổi nhóm hàng, Xóa). */
function BulkActions({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const s = useSession()
  const toast = useToast()
  const [act, setAct] = useState<BulkAct | null>(null)
  const [cats, setCats] = useState<{ id: string; name: string; level: number }[]>([])
  const [catId, setCatId] = useState('')
  const [brands, setBrands] = useState<NamedDto[] | null>(null)
  const [brandId, setBrandId] = useState('')
  useEffect(() => {
    if (act === 'category' && !cats.length) void loadCategories().then(setCats)
    // Mỗi lần mở "Đổi thương hiệu": tải lại danh sách (thương hiệu vừa thêm / xóa ở chỗ khác) và bỏ lựa chọn lần trước.
    if (act === 'brand') {
      setBrandId('')
      void api.get<{ items: NamedDto[] }>('/api/v1/catalog/brands').then((r) => setBrands(r.items))
    }
  }, [act])
  const can: Record<BulkAct, boolean> = {
    deactivate: s.can('catalog.product.update'),
    activate: s.can('catalog.product.update'),
    category: s.can('catalog.product.update'),
    brand: s.can('catalog.product.update'),
    delete: s.can('catalog.product.delete'),
  }
  const acts = (Object.keys(BULK_LABEL) as BulkAct[]).filter((k) => can[k])
  if (!acts.length) return null
  const run = async () => {
    if (act === 'category') {
      const r = await api.post<{ updated: number }>('/api/v1/catalog/products/set-category', {
        ids,
        categoryId: catId,
      })
      toast.success(`Đã đổi nhóm ${r.updated} hàng`)
    } else if (act === 'brand') {
      const r = await api.post<{ updated: number }>('/api/v1/catalog/products/set-brand', {
        ids,
        brandId: brandId || null,
      })
      toast.success(`Đã đổi thương hiệu ${r.updated} hàng`)
    } else {
      let ok = 0
      const loi: string[] = []
      for (const id of ids) {
        try {
          if (act === 'delete') await api.del(`/api/v1/catalog/products/${id}`)
          else await api.post(`/api/v1/catalog/products/${id}/${act}`, {})
          ok++
        } catch (e) {
          loi.push(errorText(e))
        }
      }
      if (ok) toast.success(`${BULK_LABEL[act!]}: xong ${ok} hàng`)
      if (loi.length)
        toast.error(`${loi.length} hàng không làm được: ${[...new Set(loi)].slice(0, 3).join('; ')}`)
    }
    setAct(null)
    onDone()
  }
  return (
    <>
      <select
        className="k-select"
        aria-label="Thao tác khác"
        value=""
        disabled={!ids.length}
        title={ids.length ? undefined : 'Chọn hàng trong bảng'}
        onChange={(e) => setAct((e.target.value || null) as BulkAct | null)}
      >
        <option value="">Thao tác khác{ids.length ? ` (${ids.length})` : ''}</option>
        {acts.map((k) => (
          <option key={k} value={k}>
            {BULK_LABEL[k]}
          </option>
        ))}
      </select>
      <ConfirmDialog
        open={act !== null}
        title={act ? `${BULK_LABEL[act]} ${ids.length} hàng?` : ''}
        danger={act === 'delete'}
        message={
          act === 'delete'
            ? 'Hàng đã có giao dịch sẽ không xóa được — dùng Ngừng kinh doanh.'
            : act === 'deactivate' || act === 'activate'
              ? 'Áp dụng cho toàn hệ thống (mọi chi nhánh).'
              : act === 'brand'
                ? 'Để trống = bỏ thương hiệu của các hàng đã chọn.'
                : undefined
        }
        extra={
          act === 'brand' ? (
            <select
              className="k-select"
              aria-label="Thương hiệu mới"
              value={brandId}
              onChange={(e) => setBrandId(e.target.value)}
            >
              <option value="">— không thương hiệu —</option>
              {(brands ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : (
            act === 'category' && (
              <select
                className="k-select"
                aria-label="Nhóm hàng mới"
                value={catId}
                onChange={(e) => setCatId(e.target.value)}
              >
                <option value="">— chọn nhóm hàng —</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {'— '.repeat(Math.max(0, c.level - 1))}
                    {c.name}
                  </option>
                ))}
              </select>
            )
          )
        }
        confirmText={act ? BULK_LABEL[act] : 'Đồng ý'}
        onConfirm={async () => {
          if (act === 'category' && !catId) {
            toast.error('Chọn nhóm hàng mới')
            return
          }
          await run()
        }}
        onClose={() => setAct(null)}
      />
    </>
  )
}

export function ProductsPage() {
  const s = useSession()
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  const [stock, setStock] = useState('')
  // Vòng 5 (KV-019, KV-020): thêm lọc thương hiệu / loại / NCC / thời gian tạo / bán trực tiếp; mặc định mới tạo lên đầu.
  const [f, setF] = useState({
    // KV-057: như KiotViet, mặc định chỉ hiện hàng đang kinh doanh ở chi nhánh đang xem.
    branchBusiness: 'true',
    attribute: '',
    allowsSale: '',
    createdFrom: '',
    createdTo: '',
  })
  const setFilter = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  // Lọc nhiều điều kiện (như KiotViet): loại hàng, thương hiệu, NCC, vị trí chọn nhiều.
  const [mf, setMf] = useState<Record<'type' | 'brandId' | 'supplierId' | 'shelfId', string[]>>({
    type: [],
    brandId: [],
    supplierId: [],
    shelfId: [],
  })
  const setM = (k: keyof typeof mf, v: string[]) => setMf((x) => ({ ...x, [k]: v }))
  const shelves = useShelfOptions()
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'createdAt', dir: 'desc' })
  const [brands, setBrands] = useState<NamedDto[]>([])
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    void api
      .get<{ items: NamedDto[] }>('/api/v1/catalog/brands')
      .then((r) => setBrands(r.items))
      .catch(() => setBrands([]))
    void api
      .get<Page<{ id: string; name: string }>>('/api/v1/partners/suppliers', { limit: 200 })
      .then((r) => setSuppliers(r.items))
      .catch(() => setSuppliers([]))
  }, [s.branchId])
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [labels, setLabels] = useState<ProductDto[] | null>(null)
  const page = usePage<ProductDto>(
    (cursor) =>
      api.get<Page<ProductDto>>('/api/v1/catalog/products', {
        q,
        categoryId: cat,
        status,
        stock,
        ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)),
        ...Object.fromEntries(Object.entries(mf).flatMap(([k, v]) => (v.length ? [[k, v.join(',')]] : []))),
        sort: `${sort.dir === 'desc' ? '-' : ''}${SORT_PARAM[sort.key] ?? 'code'}`,
        withTotal: true,
        cursor,
      }),
    [q, cat, status, stock, f, mf, sort.key, sort.dir, s.branchId],
  )
  const showCost = s.can('cost.view')
  return (
    <div className="k-page">
      <PageHeader
        title="Hàng hóa"
        actions={
          <>
            {s.can('catalog.product.import') && <Button onClick={() => setImporting(true)}>Nhập file</Button>}
            {s.can('catalog.product.export') && (
              <Button
                onClick={() =>
                  void saveBlob(
                    '/api/v1/catalog/products/export',
                    'hang-hoa.xlsx',
                    selected.length ? { ids: selected.join(',') } : undefined,
                  )
                }
              >
                Xuất Excel{selected.length ? ` (${selected.length})` : ''}
              </Button>
            )}
            {s.can('catalog.product.print_label') && (
              <Button
                disabled={!selected.length}
                title={selected.length ? undefined : 'Chọn hàng cần in tem trong bảng'}
                onClick={() => setLabels(page.rows.filter((p) => selected.includes(p.id)))}
              >
                In tem mã{selected.length ? ` (${selected.length})` : ''}
              </Button>
            )}
            <BulkActions
              ids={selected}
              onDone={() => {
                setSelected([])
                void page.reload()
              }}
            />
            {s.can('catalog.product.create') && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                + Thêm hàng
              </Button>
            )}
          </>
        }
      />
      <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: 12 }}>
        <CategoryTree value={cat} onChange={setCat} onChanged={() => void page.reload()} />
        <div>
          <ErrorBanner error={page.error} />
          <DataTable
            id="products"
            rows={page.rows}
            rowKey={(p) => p.id}
            loading={page.loading}
            hasMore={page.hasMore}
            onLoadMore={page.loadMore}
            onRowClick={(p) => setOpen(p.id)}
            selectable
            selected={selected}
            onSelect={setSelected}
            toolbar={
              <>
                <input
                  className="k-input"
                  style={{ width: 280 }}
                  placeholder="Tìm mã, tên, mã vạch"
                  aria-label="Tìm hàng"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                <select
                  className="k-select"
                  aria-label="Trạng thái"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="ACTIVE">Đang kinh doanh</option>
                  <option value="INACTIVE">Ngừng kinh doanh</option>
                  <option value="ALL">Tất cả</option>
                </select>
                <select
                  className="k-select"
                  aria-label="Tồn kho"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                >
                  <option value="">Tồn kho: tất cả</option>
                  <option value="in">Còn hàng</option>
                  <option value="out">Hết hàng</option>
                  <option value="below_min">Dưới định mức</option>
                  <option value="above_max">Vượt định mức</option>
                </select>
                <MultiSelect
                  label="Loại hàng"
                  options={[
                    { value: 'GOODS', label: 'Hàng hóa' },
                    { value: 'SERVICE', label: 'Dịch vụ' },
                    { value: 'COMBO', label: 'Combo – đóng gói' },
                  ]}
                  value={mf.type}
                  onChange={(v) => setM('type', v)}
                />
                {brands.length > 0 && (
                  <MultiSelect
                    label="Thương hiệu"
                    options={brands.map((b) => ({ value: b.id, label: b.name }))}
                    value={mf.brandId}
                    onChange={(v) => setM('brandId', v)}
                  />
                )}
                {suppliers.length > 0 && (
                  <MultiSelect
                    label="Nhà cung cấp"
                    options={suppliers.map((x) => ({ value: x.id, label: x.name }))}
                    value={mf.supplierId}
                    onChange={(v) => setM('supplierId', v)}
                  />
                )}
                {shelves.length > 0 && (
                  <MultiSelect
                    label="Vị trí"
                    options={shelves}
                    value={mf.shelfId}
                    onChange={(v) => setM('shelfId', v)}
                  />
                )}
                <input
                  className="k-input"
                  aria-label="Thuộc tính"
                  placeholder="Thuộc tính (vd. Màu:Đỏ)"
                  value={f.attribute}
                  onChange={(e) => setFilter('attribute', e.target.value)}
                />
                <select
                  className="k-select"
                  aria-label="Kinh doanh tại chi nhánh"
                  value={f.branchBusiness}
                  onChange={(e) => setFilter('branchBusiness', e.target.value)}
                >
                  <option value="true">Kinh doanh tại chi nhánh này</option>
                  <option value="false">Ngừng kinh doanh tại chi nhánh này</option>
                  <option value="">Mọi chi nhánh</option>
                </select>
                <select
                  className="k-select"
                  aria-label="Bán trực tiếp"
                  value={f.allowsSale}
                  onChange={(e) => setFilter('allowsSale', e.target.value)}
                >
                  <option value="">Bán trực tiếp: tất cả</option>
                  <option value="true">Có</option>
                  <option value="false">Không</option>
                </select>
                <label className="k-muted" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  Tạo từ
                  <DateInput
                    aria-label="Tạo từ ngày"
                    value={f.createdFrom}
                    onChange={(v) => setFilter('createdFrom', v)}
                  />
                  đến
                  <DateInput
                    aria-label="Tạo đến ngày"
                    value={f.createdTo}
                    onChange={(v) => setFilter('createdTo', v)}
                  />
                </label>
              </>
            }
            total={page.total}
            sums={page.sums && { onHand: formatQty(page.sums.onHand ?? '0') }}
            sort={sort}
            onSort={setSort}
            columns={[
              { key: 'code', title: 'Mã hàng', sortable: true },
              { key: 'barcode', title: 'Mã vạch', hidden: true },
              {
                key: 'fullName',
                title: 'Tên hàng',
                sortable: true,
                render: (p) => (
                  <>
                    {p.fullName} {p.units.length > 0 && <Badge>{p.units.length + 1} đơn vị</Badge>}
                  </>
                ),
              },
              { key: 'categoryName', title: 'Nhóm hàng' },
              { key: 'unitName', title: 'ĐVT' },
              {
                key: 'basePrice',
                title: 'Giá bán',
                align: 'right',
                sortable: true,
                render: (p) => formatMoney(p.basePrice),
              },
              ...(showCost
                ? [
                    {
                      key: 'cost',
                      title: 'Giá vốn',
                      align: 'right' as const,
                      render: (p: ProductDto) => (p.cost === undefined ? '' : formatMoney(p.cost)),
                    },
                  ]
                : []),
              {
                key: 'onHand',
                title: 'Tồn kho',
                align: 'right',
                render: (p) => (p.type === 'SERVICE' ? '' : formatQty(p.onHand)),
              },
              {
                key: 'createdAt',
                title: 'Thời gian tạo',
                sortable: true,
                render: (p) => formatDateTime(p.createdAt),
                exportValue: (p) => p.createdAt,
              },
              {
                key: 'status',
                title: 'Trạng thái',
                hidden: true,
                render: (p) => <StatusBadge status={p.status} />,
              },
            ]}
          />
        </div>
      </div>
      <ProductForm
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(_p, again) => {
          if (!again) setCreating(false)
          void page.reload()
        }}
      />
      {labels && <LabelPrintDialog products={labels} onClose={() => setLabels(null)} />}
      <ImportModal open={importing} onClose={() => setImporting(false)} onDone={() => void page.reload()} />
      <ProductDetail id={open} onClose={() => setOpen(null)} onChanged={() => void page.reload()} />
    </div>
  )
}

/** Vòng 6 (KV-031): tồn theo chi nhánh — mọi chi nhánh được xem (kể cả 0), dòng tổng, ô tìm chi nhánh, SL khách đặt. */
function StockTab({ rows, unit }: { rows: StockRowDto[]; unit: string }) {
  const [q, setQ] = useState('')
  const key = (x: string) =>
    x
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
  const shown = q ? rows.filter((r) => key(r.branchName).includes(key(q))) : rows
  const sum = (f: (r: StockRowDto) => string) => shown.reduce((t, r) => t.plus(f(r)), toD(0)).toString()
  return (
    <table className="k-table" aria-label="Tồn theo chi nhánh">
      <thead>
        <tr>
          <th>Chi nhánh</th>
          <th>Kho</th>
          <th className="k-num">Tồn ({unit})</th>
          <th className="k-num">Khách đặt</th>
        </tr>
        <tr className="k-row--sum" data-testid="stock-sum">
          <td colSpan={2}>
            <input
              className="k-input"
              placeholder="Tìm tên chi nhánh"
              aria-label="Tìm chi nhánh"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </td>
          <td className="k-num">
            <b>{formatQty(sum((r) => r.onHand))}</b>
          </td>
          <td className="k-num">
            <b>{formatQty(sum((r) => r.customerOrdered))}</b>
          </td>
        </tr>
      </thead>
      <tbody>
        {shown.map((r) => (
          <tr key={r.warehouseId}>
            <td>{r.branchName}</td>
            <td>{r.warehouseName}</td>
            <td className="k-num">{formatQty(r.onHand)}</td>
            <td className="k-num">{formatQty(r.customerOrdered)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
