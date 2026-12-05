import { useEffect, useRef, useState } from 'react'
import type { BranchDto, Page, PriceBookDto, PriceItemDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  ErrorBanner,
  Field,
  PageHeader,
  PercentInput,
  PriceInput,
  SelectField,
  TextField,
  formatMoney,
  formatQty,
  useFitTable,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { flattenCategories, loadCategories } from './shared'

const GENERAL = 'GENERAL'
const ROUNDING = [
  ['NONE', 'Không làm tròn'],
  ['UNIT', 'Đến đồng'],
  ['TEN', 'Đến chục'],
  ['HUNDRED', 'Đến trăm'],
  ['THOUSAND', 'Đến nghìn'],
  ['TEN_THOUSAND', 'Đến chục nghìn'],
] as const

type Form = {
  name: string
  startAt: string
  endAt: string
  status: 'ACTIVE' | 'INACTIVE'
  baseSource: string
  basePriceBookId: string
  formulaType: string
  formulaSign: '+' | '-'
  formulaValue: string
  rounding: string
  autoUpdate: boolean
  autoAddProducts: boolean
  outsideRule: 'ALLOW_WARN' | 'DENY'
  branchIds: string[]
}
const empty: Form = {
  name: '',
  startAt: '',
  endAt: '',
  status: 'ACTIVE',
  baseSource: '',
  basePriceBookId: '',
  formulaType: '',
  formulaSign: '-',
  formulaValue: '',
  rounding: 'NONE',
  autoUpdate: false,
  autoAddProducts: false,
  outsideRule: 'ALLOW_WARN',
  branchIds: [],
}
const toForm = (b: PriceBookDto): Form => ({
  name: b.name,
  startAt: b.startAt?.slice(0, 10) ?? '',
  endAt: b.endAt?.slice(0, 10) ?? '',
  status: b.status,
  baseSource: b.baseSource ?? '',
  basePriceBookId: b.basePriceBookId ?? '',
  formulaType: b.formulaType ?? '',
  formulaSign: b.formulaValue?.startsWith('-') ? '-' : '+',
  formulaValue: b.formulaValue?.replace(/^-/, '') ?? '',
  rounding: b.rounding,
  autoUpdate: b.autoUpdate,
  autoAddProducts: b.autoAddProducts,
  outsideRule: b.outsideRule,
  branchIds: b.scopes.filter((x) => x.type === 'BRANCH').map((x) => x.id),
})

/** Bộ lọc hàng trong bảng giá — đặt ở cột trái dưới danh sách bảng giá (chủ dự án 05/12: tận dụng khoảng trống như KiotViet). */
type ItemFilter = { q: string; cat: string; below: boolean }

function Filters({ v, onChange }: { v: ItemFilter; onChange: (v: ItemFilter) => void }) {
  // H11 (KV-055): lọc nhóm hàng.
  const [cats, setCats] = useState<{ id: string; label: string }[]>([])
  useEffect(() => {
    void loadCategories()
      .then((c) => setCats(flattenCategories(c)))
      .catch(() => setCats([]))
  }, [])
  return (
    <div className="w-side-filter">
      <label className="w-side-filter__label" htmlFor="pb-q">
        Tìm kiếm
      </label>
      <input
        id="pb-q"
        className="k-input"
        placeholder="Tìm mã, tên hàng"
        aria-label="Tìm hàng trong bảng giá"
        value={v.q}
        onChange={(e) => onChange({ ...v, q: e.target.value })}
      />
      <label className="w-side-filter__label" htmlFor="pb-cat">
        Nhóm hàng
      </label>
      <select
        id="pb-cat"
        className="k-select"
        aria-label="Nhóm hàng"
        value={v.cat}
        onChange={(e) => onChange({ ...v, cat: e.target.value })}
      >
        <option value="">Mọi nhóm hàng</option>
        {cats.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      <Checkbox
        label="Hàng bán dưới giá vốn"
        checked={v.below}
        onChange={(below) => onChange({ ...v, below })}
      />
    </div>
  )
}

function Items({
  bookId,
  canEdit,
  reloadKey,
  filter,
}: {
  bookId: string
  canEdit: boolean
  reloadKey: number
  filter: ItemFilter
}) {
  const toast = useToast()
  const { q, below, cat } = filter
  const [draft, setDraft] = useState<Record<string, string | null>>({})
  const wrapRef = useRef<HTMLDivElement>(null)
  useFitTable(wrapRef)
  const page = usePage<PriceItemDto>(
    (cursor) =>
      api.get<Page<PriceItemDto>>(`/api/v1/catalog/price-books/${bookId}/items`, {
        q,
        belowCost: below || undefined,
        onlyInBook: bookId !== GENERAL || undefined,
        ...(cat ? { categoryId: cat } : {}),
        cursor,
      }),
    [bookId, q, below, cat, reloadKey],
  )
  useEffect(() => setDraft({}), [bookId, reloadKey])
  const changed = Object.entries(draft)
  return (
    <div>
      <div className="k-toolbar">
        <div style={{ flex: 1 }} />
        {canEdit && (
          <Button
            variant="primary"
            disabled={!changed.length}
            onClick={async () => {
              try {
                await api.put(
                  `/api/v1/catalog/price-books/${bookId}/items`,
                  changed.map(([productId, price]) => ({ productId, price })),
                )
                toast.success(`Đã lưu ${changed.length} giá`)
                setDraft({})
                await page.reload()
              } catch (e) {
                toast.error(e)
              }
            }}
          >
            Lưu giá ({changed.length})
          </Button>
        )}
      </div>
      <ErrorBanner error={page.error} />
      <div className="k-table-wrap" ref={wrapRef}>
        <table className="k-table">
          <thead>
            <tr>
              <th>Mã hàng</th>
              <th>Tên hàng</th>
              <th>ĐVT</th>
              <th className="k-num">Tồn kho</th>
              <th className="k-num">Giá chung</th>
              {page.rows[0]?.cost !== undefined && <th className="k-num">Giá vốn</th>}
              {page.rows[0]?.lastPurchasePrice !== undefined && <th className="k-num">Giá nhập cuối</th>}
              <th className="k-num" style={{ width: 170 }}>
                Giá trong bảng
              </th>
              {bookId !== GENERAL && canEdit && <th />}
            </tr>
          </thead>
          <tbody>
            {page.rows.map((r) => {
              const v = r.productId in draft ? draft[r.productId] : r.price
              return (
                <tr key={r.productId} style={{ opacity: v === null ? 0.5 : 1 }}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.unitName}</td>
                  <td className="k-num">{formatQty(r.onHand ?? '0')}</td>
                  <td className="k-num">{formatMoney(r.generalPrice)}</td>
                  {r.cost !== undefined && <td className="k-num">{formatMoney(r.cost)}</td>}
                  {r.lastPurchasePrice !== undefined && (
                    <td className="k-num">{formatMoney(r.lastPurchasePrice ?? '')}</td>
                  )}
                  <td>
                    {canEdit && v !== null ? (
                      <PriceInput
                        aria-label={`Giá ${r.code}`}
                        value={v ?? ''}
                        onChange={(nv) => setDraft((d) => ({ ...d, [r.productId]: nv }))}
                      />
                    ) : (
                      <span className="k-num">{v === null ? '(bỏ khỏi bảng)' : formatMoney(v)}</span>
                    )}
                  </td>
                  {bookId !== GENERAL && canEdit && (
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Bỏ khỏi bảng"
                        onClick={() =>
                          setDraft((d) => ({ ...d, [r.productId]: v === null ? r.price : null }))
                        }
                      >
                        {v === null ? '↺' : '✕'}
                      </Button>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="k-table__foot">
          <span>{page.rows.length} dòng</span>
          {page.hasMore && (
            <Button size="sm" onClick={page.loadMore}>
              Xem thêm
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

export function PriceBooksPage() {
  const s = useSession()
  const toast = useToast()
  const [books, setBooks] = useState<PriceBookDto[]>([])
  const [branches, setBranches] = useState<BranchDto[]>([])
  const [cur, setCur] = useState<string>(GENERAL)
  const [f, setF] = useState<Form>(empty)
  const [isNew, setIsNew] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [del, setDel] = useState(false)
  const [filter, setFilter] = useState<ItemFilter>({ q: '', cat: '', below: false })
  const load = async () =>
    setBooks((await api.get<{ items: PriceBookDto[] }>('/api/v1/catalog/price-books')).items)
  useEffect(() => {
    void load()
    void api
      .get<{ items: BranchDto[] }>('/api/v1/platform/branches')
      .then((r) => setBranches(r.items))
      .catch(() => {})
  }, [])
  const book = books.find((b) => b.id === cur)
  useEffect(() => {
    setErr(null)
    if (book) setF(toForm(book))
  }, [cur, book?.id])
  const canEdit = isNew ? s.can('catalog.price_book.create') : s.can('catalog.price_book.update')
  const save = async () => {
    setErr(null)
    const body = {
      name: f.name,
      startAt: f.startAt ? `${f.startAt}T00:00:00+07:00` : null,
      endAt: f.endAt ? `${f.endAt}T23:59:59+07:00` : null,
      status: f.status,
      baseSource: f.baseSource || null,
      basePriceBookId: f.baseSource === 'PRICEBOOK' ? f.basePriceBookId : null,
      formulaType: f.baseSource && f.formulaType ? f.formulaType : null,
      formulaValue:
        f.baseSource && f.formulaType && f.formulaValue
          ? (f.formulaSign === '-' ? '-' : '') + f.formulaValue
          : null,
      rounding: f.rounding,
      autoUpdate: !!f.baseSource && f.autoUpdate,
      autoAddProducts: !!f.baseSource && f.autoAddProducts,
      outsideRule: f.outsideRule,
      scopes: f.branchIds.map((id) => ({ type: 'BRANCH', id })),
    }
    try {
      const r = isNew
        ? await api.post<PriceBookDto>('/api/v1/catalog/price-books', body)
        : await api.put<PriceBookDto>(`/api/v1/catalog/price-books/${cur}`, body)
      toast.success('Đã lưu bảng giá')
      setIsNew(false)
      await load()
      setCur(r.id)
      setReloadKey((k) => k + 1)
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <div className="k-page">
      <PageHeader
        title="Thiết lập giá"
        actions={
          s.can('catalog.price_book.create') && (
            <Button
              variant="primary"
              onClick={() => {
                setIsNew(true)
                setCur('')
                setF(empty)
              }}
            >
              + Bảng giá
            </Button>
          )
        }
      />
      <div className="w-split">
        <div className="w-side">
          <div className="w-list">
            <button
              className={cur === GENERAL ? 'active' : ''}
              onClick={() => {
                setIsNew(false)
                setCur(GENERAL)
              }}
            >
              Bảng giá chung
            </button>
            {books.map((b) => (
              <button
                key={b.id}
                className={cur === b.id ? 'active' : ''}
                onClick={() => {
                  setIsNew(false)
                  setCur(b.id)
                }}
              >
                <span style={{ color: b.effective ? undefined : 'var(--k-danger)' }}>{b.name}</span>
                <span style={{ flex: 1 }} />
                {b.isUpdating && <Badge tone="warning">đang cập nhật</Badge>}
                <Badge>{b.itemCount}</Badge>
              </button>
            ))}
          </div>
          {!isNew && cur && <Filters v={filter} onChange={setFilter} />}
        </div>
        <div>
          {(isNew || (cur !== GENERAL && book)) && (
            <div className="k-card" style={{ marginBottom: 12 }}>
              <ErrorBanner error={err} />
              <div className="k-grid2">
                <TextField
                  label="Tên bảng giá *"
                  value={f.name}
                  onChange={(v) => setF({ ...f, name: v })}
                  disabled={!canEdit}
                />
                <SelectField
                  label="Trạng thái"
                  value={f.status}
                  onChange={(v) => setF({ ...f, status: v as Form['status'] })}
                  options={[
                    { value: 'ACTIVE', label: 'Áp dụng' },
                    { value: 'INACTIVE', label: 'Chưa áp dụng' },
                  ]}
                  disabled={!canEdit}
                />
                <TextField
                  label="Hiệu lực từ"
                  type="date"
                  value={f.startAt}
                  onChange={(v) => setF({ ...f, startAt: v })}
                  disabled={!canEdit}
                />
                <TextField
                  label="Hiệu lực đến"
                  type="date"
                  value={f.endAt}
                  onChange={(v) => setF({ ...f, endAt: v })}
                  disabled={!canEdit}
                />
                <SelectField
                  label="Lấy giá từ"
                  value={f.baseSource}
                  disabled={!canEdit}
                  onChange={(v) => setF({ ...f, baseSource: v })}
                  options={[
                    { value: '', label: 'Nhập tay' },
                    { value: 'GENERAL', label: 'Bảng giá chung' },
                    { value: 'PRICEBOOK', label: 'Bảng giá khác' },
                    { value: 'COST', label: 'Giá vốn (áp 1 lần)' },
                    { value: 'LAST_PURCHASE', label: 'Giá nhập cuối (áp 1 lần)' },
                  ]}
                />
                {f.baseSource === 'PRICEBOOK' && (
                  <SelectField
                    label="Bảng giá gốc"
                    value={f.basePriceBookId}
                    disabled={!canEdit}
                    onChange={(v) => setF({ ...f, basePriceBookId: v })}
                    options={books.filter((b) => b.id !== cur).map((b) => ({ value: b.id, label: b.name }))}
                    placeholder="— Chọn —"
                  />
                )}
                {f.baseSource && (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
                    <SelectField
                      label="Công thức"
                      value={f.formulaSign}
                      disabled={!canEdit}
                      onChange={(v) => setF({ ...f, formulaSign: v as '+' | '-' })}
                      options={[
                        { value: '+', label: '+ tăng' },
                        { value: '-', label: '− giảm' },
                      ]}
                    />
                    <Field label=" ">
                      {f.formulaType === 'AMOUNT' ? (
                        <PriceInput
                          aria-label="Giá trị"
                          value={f.formulaValue}
                          onChange={(v) => setF({ ...f, formulaValue: v })}
                        />
                      ) : (
                        <PercentInput
                          aria-label="Giá trị"
                          value={f.formulaValue}
                          onChange={(v) => setF({ ...f, formulaValue: v })}
                        />
                      )}
                    </Field>
                    <SelectField
                      label=" "
                      value={f.formulaType}
                      disabled={!canEdit}
                      onChange={(v) => setF({ ...f, formulaType: v })}
                      options={[
                        { value: '', label: 'Không' },
                        { value: 'PERCENT', label: '%' },
                        { value: 'AMOUNT', label: 'VNĐ' },
                      ]}
                    />
                  </div>
                )}
                <SelectField
                  label="Làm tròn"
                  value={f.rounding}
                  disabled={!canEdit}
                  onChange={(v) => setF({ ...f, rounding: v })}
                  options={ROUNDING.map(([v, l]) => ({ value: v, label: l }))}
                />
                <SelectField
                  label="Bán hàng ngoài bảng giá"
                  value={f.outsideRule}
                  disabled={!canEdit}
                  onChange={(v) => setF({ ...f, outsideRule: v as Form['outsideRule'] })}
                  options={[
                    { value: 'ALLOW_WARN', label: 'Cho phép (có cảnh báo)' },
                    { value: 'DENY', label: 'Chỉ hàng có trong bảng' },
                  ]}
                />
              </div>
              {(f.baseSource === 'GENERAL' || f.baseSource === 'PRICEBOOK') && (
                <div style={{ display: 'flex', gap: 16, marginBottom: 8 }}>
                  <Checkbox
                    label="Tự động cập nhật khi bảng gốc đổi giá"
                    checked={f.autoUpdate}
                    disabled={!canEdit}
                    onChange={(v) => setF({ ...f, autoUpdate: v })}
                  />
                  <Checkbox
                    label="Tự thêm hàng từ bảng gốc"
                    checked={f.autoAddProducts}
                    disabled={!canEdit}
                    onChange={(v) => setF({ ...f, autoAddProducts: v })}
                  />
                </div>
              )}
              <div className="k-field">
                <label>Áp dụng cho chi nhánh (bỏ trống = toàn chuỗi)</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
                  {branches.map((b) => (
                    <Checkbox
                      key={b.id}
                      label={b.name}
                      checked={f.branchIds.includes(b.id)}
                      disabled={!canEdit}
                      onChange={(on) =>
                        setF({
                          ...f,
                          branchIds: on ? [...f.branchIds, b.id] : f.branchIds.filter((x) => x !== b.id),
                        })
                      }
                    />
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                {!isNew && s.can('catalog.price_book.delete') && (
                  <Button variant="danger" onClick={() => setDel(true)}>
                    Xóa
                  </Button>
                )}
                {!isNew && canEdit && book?.baseSource && (
                  <Button
                    onClick={async () => {
                      if (!window.confirm('Tính lại giá toàn bảng theo công thức?')) return
                      try {
                        const r = await api.post<{ changed: number }>(
                          `/api/v1/catalog/price-books/${cur}/apply-formula`,
                          {
                            addMissing: true,
                            costBranchId:
                              book.baseSource === 'COST' || book.baseSource === 'LAST_PURCHASE'
                                ? (s.branchId ?? undefined)
                                : undefined,
                          },
                        )
                        toast.success(`Đã cập nhật ${r.changed} giá`)
                        setReloadKey((k) => k + 1)
                        await load()
                      } catch (e) {
                        setErr(e)
                      }
                    }}
                  >
                    Áp công thức cho toàn bảng
                  </Button>
                )}
                {!isNew && canEdit && (
                  <Button
                    onClick={async () => {
                      try {
                        const r = await api.post<{ added: number }>(
                          `/api/v1/catalog/price-books/${cur}/items/add`,
                          { all: true },
                        )
                        toast.success(`Đã thêm ${r.added} hàng`)
                        setReloadKey((k) => k + 1)
                        await load()
                      } catch (e) {
                        setErr(e)
                      }
                    }}
                  >
                    Thêm tất cả hàng
                  </Button>
                )}
                {canEdit && (
                  <Button variant="primary" disabled={!f.name} onClick={save}>
                    Lưu bảng giá
                  </Button>
                )}
              </div>
            </div>
          )}
          {!isNew && cur && (
            <Items
              bookId={cur}
              canEdit={s.can('catalog.price_book.update')}
              reloadKey={reloadKey}
              filter={filter}
            />
          )}
        </div>
      </div>
      <ConfirmDialog
        open={del}
        danger
        title="Xóa bảng giá"
        message={`Xóa "${book?.name}"?`}
        confirmText="Xóa"
        onClose={() => setDel(false)}
        onConfirm={async () => {
          setDel(false)
          try {
            await api.del(`/api/v1/catalog/price-books/${cur}`)
            setCur(GENERAL)
            await load()
          } catch (e) {
            setErr(e)
          }
        }}
      />
    </div>
  )
}
