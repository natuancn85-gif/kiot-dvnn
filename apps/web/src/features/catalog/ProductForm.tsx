import { useEffect, useState } from 'react'
import type { NamedDto, PriceBookDto, ProductDto, ProductLookupDto, WarehouseDto } from '@kiot/api-client'
import { toD } from '@kiot/domain-core'
import {
  Button,
  Checkbox,
  ErrorBanner,
  Field,
  Modal,
  PriceInput,
  QtyInput,
  SearchSuggest,
  SelectField,
  TextField,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { useBranchSetting } from '../../lib/use-branch-setting'
import { flattenCategories, loadCategories } from './shared'

interface UnitRow {
  id?: string
  unitName: string
  conversionValue: string
  basePrice: string
  barcode: string
}
interface FormState {
  code: string
  barcode: string
  name: string
  type: 'GOODS' | 'SERVICE' | 'COMBO'
  categoryId: string
  brandId: string
  unitName: string
  basePrice: string
  vatRateSale: string
  minQty: string
  maxQty: string
  description: string
  /** Vòng 7 (KV-025): trọng lượng (gram), vị trí ở chi nhánh đang làm, chi nhánh ngừng bán. */
  weight: string
  shelfIds: string[]
  inactiveBranchIds: string[]
  allowsSale: boolean
  allowFractionQty: boolean
  /** CR-035: theo dõi Serial/IMEI (chỉ hiện khi chi nhánh đang làm bật quản lý serial). */
  isSerialTracked: boolean
  serialRequired: boolean
  barcodes: string
  attributes: { name: string; value: string }[]
  units: UnitRow[]
  /** Gói 4: thành phần combo. */
  components: { productId: string; label: string; unitName: string; quantity: string; basePrice: string }[]
}

/**
 * CR-044 (thử 100 lần — màn hình 5): mã vạch EAN-13 nội bộ cho hàng không có mã vạch nhà sản xuất — đầu "20" (vùng
 * GS1 dành cho dùng trong cửa hàng, không trùng mã sản phẩm thật) + 10 số ngẫu nhiên + số kiểm tra.
 */
export function internalEan13(rand: () => number = Math.random): string {
  let d = '20'
  for (let i = 0; i < 10; i++) d += String(Math.floor(rand() * 10))
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number.parseInt(d[i]!, 10) * (i % 2 ? 3 : 1)
  return d + String((10 - (sum % 10)) % 10)
}

const fromProduct = (p?: ProductDto): FormState => ({
  code: p?.code ?? '',
  barcode: p?.barcode ?? '',
  name: p?.name ?? '',
  type: p?.type ?? 'GOODS',
  categoryId: p?.categoryId ?? '',
  brandId: p?.brandId ?? '',
  unitName: p ? p.unitName : 'Cái', // CR-044: hàng mới gợi ý sẵn ĐVT "Cái"
  basePrice: p ? p.basePrice : '',
  vatRateSale: p?.vatRateSale ?? '',
  minQty: p?.minQty ?? '',
  maxQty: p?.maxQty ?? '',
  description: p?.description ?? '',
  weight: p?.weight ?? '',
  shelfIds: p?.shelfIds ?? [],
  inactiveBranchIds: p?.inactiveBranchIds ?? [],
  allowsSale: p?.allowsSale ?? true,
  allowFractionQty: p?.allowFractionQty ?? false,
  isSerialTracked: p?.isSerialTracked ?? false,
  serialRequired: p?.serialRequired ?? false,
  barcodes: (p?.barcodes ?? []).join(', '),
  attributes: p?.attributes ?? [],
  units: (p?.units ?? []).map((u) => ({
    id: u.id,
    unitName: u.unitName,
    conversionValue: u.conversionValue,
    basePrice: u.basePrice,
    barcode: u.barcode ?? '',
  })),
  components: (p?.components ?? []).map((c) => ({
    productId: c.productId,
    label: `${c.code} ${c.name}`,
    unitName: c.unitName,
    quantity: c.quantity,
    basePrice: c.basePrice,
  })),
})

/** Sao chép (vòng 5 — KV-022): giữ mọi thông tin trừ mã hàng, mã vạch (phải khác hàng gốc). */
const fromCopy = (p: ProductDto): FormState => {
  const x = fromProduct(p)
  return {
    ...x,
    code: '',
    barcode: '',
    barcodes: '',
    units: x.units.map((u) => ({ ...u, id: undefined, barcode: '' })),
  }
}

/**
 * Thêm / sửa hàng hóa (đơn vị quy đổi, mã vạch, thuộc tính). Mọi ô số dùng ô nhập chuỗi của @kiot/ui.
 * Vòng 5 (đối chiếu KiotViet): thêm mới có Giá vốn + Tồn kho ban đầu (phiếu kiểm kho đầu kỳ ở kho mặc định — như Gói 1
 * ở máy bán), nút "Lưu & tạo thêm", tạo nhóm hàng ngay cạnh ô Nhóm; `copyFrom` = Sao chép hàng.
 */
export function ProductForm({
  open,
  product,
  copyFrom,
  onClose,
  onSaved,
}: {
  open: boolean
  product?: ProductDto
  copyFrom?: ProductDto
  onClose: () => void
  /** `again`: người dùng bấm "Lưu & tạo thêm" — form đã tự làm trống, chỉ cần tải lại danh sách. */
  onSaved: (p: ProductDto, again?: boolean) => void
}) {
  const toast = useToast()
  const s = useSession()
  const canOpening =
    s.can('inventory.stocktake.create') && s.can('inventory.stocktake.complete') && s.can('cost.view')
  const [cost, setCost] = useState('')
  const [openQty, setOpenQty] = useState('')
  const [f, setF] = useState<FormState>(fromProduct(product))
  const [cats, setCats] = useState<{ id: string; label: string }[]>([])
  const [brands, setBrands] = useState<NamedDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [image, setImage] = useState<string | null>(null)
  const [shelves, setShelves] = useState<NamedDto[]>([])
  const [books, setBooks] = useState<PriceBookDto[]>([])
  /** Vòng 7 (KV-025): giá theo bảng giá khi thêm hàng (id bảng giá → giá). */
  const [bookPrices, setBookPrices] = useState<Record<string, string>>({})
  const canBooks = s.can('catalog.price_book.update')
  const myBranches = s.me?.branches ?? []
  const serialOn = useBranchSetting<boolean>('serial_tracking_enabled') === true
  useEffect(() => {
    if (!open) return
    setImage(product?.imageUrl ?? null)
    setF(copyFrom ? fromCopy(copyFrom) : fromProduct(product))
    setCost('')
    setOpenQty('')
    setBookPrices({})
    setErr(null)
    void loadCategories().then((c) => setCats(flattenCategories(c)))
    void api.get<{ items: NamedDto[] }>('/api/v1/catalog/brands').then((r) => setBrands(r.items))
    void api
      .get<{ items: NamedDto[] }>('/api/v1/catalog/shelves')
      .then((r) => setShelves(r.items))
      .catch(() => setShelves([]))
    if (!product && canBooks)
      void api
        .get<{ items: PriceBookDto[] }>('/api/v1/catalog/price-books', { status: 'ACTIVE' })
        .then((r) => setBooks(r.items))
        .catch(() => setBooks([]))
  }, [open, product, copyFrom, canBooks])
  const addShelf = async () => {
    const name = window.prompt('Tên vị trí mới')?.trim()
    if (!name) return
    try {
      const sh = await api.post<NamedDto>('/api/v1/catalog/shelves', { name })
      setShelves((x) => [...x, sh])
      set('shelfIds', [...f.shelfIds, sh.id])
    } catch (e) {
      setErr(e)
    }
  }
  /** Sau khi lưu: chi nhánh ngừng bán (đổi so với trước) + giá theo bảng giá (chỉ khi thêm mới). */
  const writeExtras = async (r: ProductDto) => {
    const before = new Set(product?.inactiveBranchIds ?? [])
    const after = new Set(f.inactiveBranchIds)
    const stop = [...after].filter((b) => !before.has(b))
    const start = [...before].filter((b) => !after.has(b))
    try {
      if (stop.length) await api.post(`/api/v1/catalog/products/${r.id}/deactivate`, { branchIds: stop })
      if (start.length) await api.post(`/api/v1/catalog/products/${r.id}/activate`, { branchIds: start })
      if (!product)
        for (const [bookId, price] of Object.entries(bookPrices))
          if (price)
            await api.put(`/api/v1/catalog/price-books/${bookId}/items`, [{ productId: r.id, price }])
    } catch (e) {
      toast.error(
        `Đã lưu hàng nhưng chưa ghi được chi nhánh / bảng giá: ${e instanceof Error ? e.message : String(e)}`,
      )
    }
  }
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }))
  /** Tồn đầu khi thêm hàng: phiếu kiểm kho đầu kỳ ở kho mặc định của chi nhánh (giá vốn = giá nhập). */
  const writeOpening = async (productId: string) => {
    if (product || !canOpening || f.type !== 'GOODS' || !toD(openQty || '0').gt(0)) return
    try {
      const wh = (await api.get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')).items.find(
        (w) => w.branchId === s.branchId && w.isDefault,
      )
      if (!wh) throw new Error('Chi nhánh chưa có kho mặc định')
      await api.command(
        '/api/v1/inventory/stocktakes',
        {
          action: 'complete',
          warehouseId: wh.id,
          isOpening: true,
          note: 'Tồn đầu khi thêm hàng',
          lines: [{ productId, actualQty: openQty, openingUnitCost: cost || '0' }],
        },
        crypto.randomUUID(),
      )
    } catch (e) {
      toast.error(`Đã tạo hàng nhưng chưa ghi được tồn đầu: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const save = async (again = false) => {
    setBusy(true)
    setErr(null)
    try {
      const body = {
        code: f.code || undefined,
        barcode: f.barcode || null,
        name: f.name,
        type: product ? undefined : f.type,
        categoryId: f.categoryId,
        brandId: f.brandId || null,
        unitName: f.unitName,
        basePrice: f.basePrice || '0',
        vatRateSale: f.vatRateSale || null,
        minQty: f.minQty || null,
        maxQty: f.maxQty || null,
        description: f.description || null,
        weight: f.weight || null,
        shelfIds: f.shelfIds,
        allowsSale: f.allowsSale,
        allowFractionQty: f.allowFractionQty,
        ...(serialOn || f.isSerialTracked !== (product?.isSerialTracked ?? false)
          ? {
              isSerialTracked: f.type === 'GOODS' && f.isSerialTracked,
              serialRequired: f.type === 'GOODS' && f.isSerialTracked && f.serialRequired,
            }
          : {}),
        barcodes: f.barcodes
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        attributes: f.attributes.filter((a) => a.name && a.value),
        ...(f.type === 'COMBO'
          ? { components: f.components.map((c) => ({ productId: c.productId, quantity: c.quantity || '0' })) }
          : {}),
        units: f.units.map((u) => ({
          id: u.id,
          unitName: u.unitName,
          conversionValue: u.conversionValue,
          basePrice: u.basePrice || '0',
          barcode: u.barcode || null,
        })),
      }
      const r = product
        ? await api.put<ProductDto>(`/api/v1/catalog/products/${product.id}`, body)
        : await api.post<ProductDto>('/api/v1/catalog/products', body)
      await writeOpening(r.id)
      await writeExtras(r)
      toast.success(product ? 'Đã lưu hàng hóa' : `Đã tạo ${r.code}`)
      if (again) {
        // Giữ nhóm / thương hiệu / đơn vị / loại như KiotViet để nhập liền nhiều hàng cùng nhóm.
        setF({
          ...fromProduct(),
          categoryId: f.categoryId,
          brandId: f.brandId,
          unitName: f.unitName,
          type: f.type,
        })
        setCost('')
        setOpenQty('')
        setBookPrices({})
        setImage(null)
        document.querySelector<HTMLInputElement>('[data-autofocus="product-code"] input')?.focus()
      }
      onSaved(r, again)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      wide
      title={
        product ? `Sửa hàng ${product.code}` : copyFrom ? `Sao chép hàng ${copyFrom.code}` : 'Thêm hàng hóa'
      }
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          {!product && (
            <Button disabled={busy || !f.name || !f.categoryId} onClick={() => void save(true)}>
              Lưu &amp; tạo thêm
            </Button>
          )}
          <Button variant="primary" disabled={busy || !f.name || !f.categoryId} onClick={() => void save()}>
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="k-grid2">
        <div data-autofocus="product-code">
          <TextField
            label="Mã hàng (để trống = tự sinh)"
            value={f.code}
            onChange={(v) => set('code', v)}
            autoFocus
          />
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <TextField label="Mã vạch" value={f.barcode} onChange={(v) => set('barcode', v)} />
          </div>
          {!f.barcode && (
            <Button
              size="sm"
              style={{ marginBottom: 10 }}
              title="Tạo mã vạch EAN-13 nội bộ (đầu 20) để in tem dán hàng"
              onClick={() => set('barcode', internalEan13())}
            >
              Tạo mã
            </Button>
          )}
        </div>
        <TextField label="Tên hàng *" value={f.name} onChange={(v) => set('name', v)} />
        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
          <SelectField
            label="Nhóm hàng *"
            value={f.categoryId}
            onChange={(v) => set('categoryId', v)}
            options={cats.map((c) => ({ value: c.id, label: c.label }))}
            placeholder="— Chọn nhóm —"
          />
          <div className="k-field">
            <Button
              size="sm"
              title="Tạo nhóm hàng mới"
              aria-label="Tạo nhóm hàng mới"
              onClick={async () => {
                const name = window.prompt('Tên nhóm hàng mới')?.trim()
                if (!name) return
                try {
                  const c = await api.post<{ id: string }>('/api/v1/catalog/categories', { name })
                  setCats(flattenCategories(await loadCategories()))
                  set('categoryId', c.id)
                } catch (e) {
                  setErr(e)
                }
              }}
            >
              +
            </Button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
          <SelectField
            label="Thương hiệu"
            value={f.brandId}
            onChange={(v) => set('brandId', v)}
            options={brands.map((b) => ({ value: b.id, label: b.name }))}
            placeholder="— Không —"
          />
          <div className="k-field">
            <Button
              size="sm"
              onClick={async () => {
                const name = window.prompt('Tên thương hiệu mới')
                if (!name) return
                try {
                  const b = await api.post<NamedDto>('/api/v1/catalog/brands', { name })
                  setBrands((x) => [...x, b])
                  set('brandId', b.id)
                } catch (e) {
                  setErr(e)
                }
              }}
            >
              +
            </Button>
          </div>
        </div>
        {!product && (
          <SelectField
            label="Loại hàng"
            value={f.type}
            onChange={(v) => set('type', v as FormState['type'])}
            options={[
              { value: 'GOODS', label: 'Hàng hóa' },
              { value: 'SERVICE', label: 'Dịch vụ' },
              { value: 'COMBO', label: 'Combo – đóng gói' },
            ]}
          />
        )}
        <TextField
          label="Đơn vị tính cơ bản"
          value={f.unitName}
          onChange={(v) => set('unitName', v)}
          placeholder="Chai, gói, kg…"
        />
        <Field label="Giá bán (bảng giá chung) *">
          <PriceInput aria-label="Giá bán" value={f.basePrice} onChange={(v) => set('basePrice', v)} />
        </Field>
        {!product && canOpening && f.type === 'GOODS' && (
          <>
            <Field label="Giá vốn">
              <PriceInput aria-label="Giá vốn ban đầu" value={cost} onChange={setCost} />
            </Field>
            <Field label="Tồn kho ban đầu">
              <QtyInput aria-label="Tồn kho ban đầu" value={openQty} onChange={setOpenQty} />
            </Field>
          </>
        )}
        <Field label="Thuế suất VAT (%)">
          <QtyInput
            aria-label="Thuế suất"
            maxScale={2}
            value={f.vatRateSale}
            onChange={(v) => set('vatRateSale', v)}
          />
        </Field>
        <Field label="Tồn ít nhất">
          <QtyInput aria-label="Tồn ít nhất" value={f.minQty} onChange={(v) => set('minQty', v)} />
        </Field>
        <Field label="Tồn nhiều nhất">
          <QtyInput aria-label="Tồn nhiều nhất" value={f.maxQty} onChange={(v) => set('maxQty', v)} />
        </Field>
        <TextField
          label="Mã vạch khác (cách nhau dấu phẩy)"
          value={f.barcodes}
          onChange={(v) => set('barcodes', v)}
        />
        {f.type !== 'SERVICE' && (
          <Field label="Trọng lượng (gram)">
            <QtyInput aria-label="Trọng lượng" value={f.weight} onChange={(v) => set('weight', v)} />
          </Field>
        )}
        {f.type !== 'SERVICE' && (
          <Field label="Vị trí (chi nhánh đang làm)">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {f.shelfIds.map((id) => (
                <span key={id} className="k-chip" data-testid="shelf-chip">
                  {shelves.find((x) => x.id === id)?.name ?? '…'}{' '}
                  <button
                    type="button"
                    aria-label="Bỏ vị trí"
                    onClick={() =>
                      set(
                        'shelfIds',
                        f.shelfIds.filter((x) => x !== id),
                      )
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
              <select
                className="k-select"
                aria-label="Thêm vị trí"
                value=""
                onChange={(e) => e.target.value && set('shelfIds', [...f.shelfIds, e.target.value])}
              >
                <option value="">Chọn vị trí…</option>
                {shelves
                  .filter((x) => !f.shelfIds.includes(x.id))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
              <Button size="sm" onClick={() => void addShelf()} aria-label="Tạo vị trí mới">
                +
              </Button>
            </div>
          </Field>
        )}
      </div>
      {myBranches.length > 1 && (
        <fieldset className="k-fieldset" data-testid="product-branches">
          <legend>Chi nhánh kinh doanh</legend>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {myBranches.map((b) => (
              <Checkbox
                key={b.id}
                label={b.name}
                checked={!f.inactiveBranchIds.includes(b.id)}
                onChange={(v) =>
                  set(
                    'inactiveBranchIds',
                    v ? f.inactiveBranchIds.filter((x) => x !== b.id) : [...f.inactiveBranchIds, b.id],
                  )
                }
              />
            ))}
          </div>
        </fieldset>
      )}
      {!product && books.length > 0 && f.type !== 'COMBO' && (
        <fieldset className="k-fieldset" data-testid="product-book-prices">
          <legend>Giá theo bảng giá (để trống = theo công thức của bảng giá)</legend>
          <div className="k-grid2">
            {books.map((b) => (
              <Field key={b.id} label={b.name}>
                <PriceInput
                  aria-label={`Giá ${b.name}`}
                  value={bookPrices[b.id] ?? ''}
                  onChange={(v) => setBookPrices((x) => ({ ...x, [b.id]: v }))}
                />
              </Field>
            ))}
          </div>
        </fieldset>
      )}
      <Checkbox
        label="Bán trực tiếp (hiện trên màn hình bán hàng)"
        checked={f.allowsSale}
        onChange={(v) => set('allowsSale', v)}
      />
      <Checkbox
        label="Cho bán số lượng lẻ (hàng cân / đo: 0,5 kg, 1,2 m…)"
        checked={f.allowFractionQty}
        onChange={(v) => set('allowFractionQty', v)}
      />
      {f.type === 'GOODS' && (serialOn || f.isSerialTracked) && (
        <div data-testid="product-serial">
          <Checkbox
            label="Quản lý theo Serial/IMEI"
            checked={f.isSerialTracked}
            onChange={(v) =>
              setF((x) => ({ ...x, isSerialTracked: v, serialRequired: v && x.serialRequired }))
            }
          />
          {f.isSerialTracked && (
            <Checkbox
              label="Bắt buộc nhập Serial/IMEI khi nhập, bán, chuyển hàng"
              checked={f.serialRequired}
              onChange={(v) => set('serialRequired', v)}
            />
          )}
        </div>
      )}
      {f.type === 'COMBO' && (
        <>
          <h3>Thành phần combo</h3>
          <p className="k-muted">
            Bán combo sẽ xuất kho từng hàng thành phần; tồn combo = số combo ráp được từ tồn thành phần.
          </p>
          <table className="k-table">
            <thead>
              <tr>
                <th>Hàng thành phần</th>
                <th>ĐVT</th>
                <th className="k-num">Số lượng</th>
                <th className="k-num">Giá bán lẻ</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {f.components.map((c, i) => (
                <tr key={c.productId}>
                  <td>{c.label}</td>
                  <td>{c.unitName}</td>
                  <td className="k-num">
                    <QtyInput
                      aria-label={`SL thành phần ${i + 1}`}
                      value={c.quantity}
                      onChange={(v) =>
                        set(
                          'components',
                          f.components.map((x, j) => (j === i ? { ...x, quantity: v } : x)),
                        )
                      }
                      style={{ width: 80 }}
                    />
                  </td>
                  <td className="k-num">{c.basePrice}</td>
                  <td>
                    <Button
                      size="sm"
                      aria-label={`Bỏ thành phần ${i + 1}`}
                      onClick={() =>
                        set(
                          'components',
                          f.components.filter((_, j) => j !== i),
                        )
                      }
                    >
                      ✕
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ maxWidth: 360 }}>
            <SearchSuggest<ProductLookupDto>
              ariaLabel="Thêm hàng thành phần"
              placeholder="Thêm hàng thành phần: mã / tên"
              load={(q) =>
                api
                  .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
                  .then((r) => r.items.filter((p) => p.type !== 'COMBO' && p.id !== product?.id))
              }
              onPick={(p) =>
                !f.components.some((c) => c.productId === p.id) &&
                set('components', [
                  ...f.components,
                  {
                    productId: p.id,
                    label: `${p.code} ${p.fullName}`,
                    unitName: p.unitName,
                    quantity: '1',
                    basePrice: p.basePrice,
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
        </>
      )}
      {f.type === 'GOODS' && (
        <>
          <h3>Đơn vị quy đổi</h3>
          {f.units.map((u, i) => (
            <div
              key={i}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 120px 160px 1fr 40px',
                gap: 8,
                alignItems: 'end',
              }}
            >
              <TextField
                label="Đơn vị"
                value={u.unitName}
                onChange={(v) =>
                  set(
                    'units',
                    f.units.map((x, j) => (j === i ? { ...x, unitName: v } : x)),
                  )
                }
              />
              <Field label={`= ? ${f.unitName || 'đơn vị cơ bản'}`}>
                <QtyInput
                  aria-label="Hệ số quy đổi"
                  value={u.conversionValue}
                  onChange={(v) =>
                    set(
                      'units',
                      f.units.map((x, j) => (j === i ? { ...x, conversionValue: v } : x)),
                    )
                  }
                />
              </Field>
              <Field label="Giá bán">
                <PriceInput
                  aria-label="Giá đơn vị"
                  value={u.basePrice}
                  onChange={(v) =>
                    set(
                      'units',
                      f.units.map((x, j) => (j === i ? { ...x, basePrice: v } : x)),
                    )
                  }
                />
              </Field>
              <TextField
                label="Mã vạch"
                value={u.barcode}
                onChange={(v) =>
                  set(
                    'units',
                    f.units.map((x, j) => (j === i ? { ...x, barcode: v } : x)),
                  )
                }
              />
              <div className="k-field">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Bỏ đơn vị"
                  onClick={() =>
                    set(
                      'units',
                      f.units.filter((_, j) => j !== i),
                    )
                  }
                >
                  ✕
                </Button>
              </div>
            </div>
          ))}
          <Button
            size="sm"
            onClick={() =>
              set('units', [...f.units, { unitName: '', conversionValue: '', basePrice: '', barcode: '' }])
            }
          >
            + Thêm đơn vị
          </Button>
        </>
      )}
      <h3>Thuộc tính</h3>
      {f.attributes.map((a, i) => (
        <div
          key={i}
          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 40px', gap: 8, alignItems: 'end' }}
        >
          <TextField
            label="Tên (màu, size…)"
            value={a.name}
            onChange={(v) =>
              set(
                'attributes',
                f.attributes.map((x, j) => (j === i ? { ...x, name: v } : x)),
              )
            }
          />
          <TextField
            label="Giá trị"
            value={a.value}
            onChange={(v) =>
              set(
                'attributes',
                f.attributes.map((x, j) => (j === i ? { ...x, value: v } : x)),
              )
            }
          />
          <div className="k-field">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                set(
                  'attributes',
                  f.attributes.filter((_, j) => j !== i),
                )
              }
            >
              ✕
            </Button>
          </div>
        </div>
      ))}
      <Button size="sm" onClick={() => set('attributes', [...f.attributes, { name: '', value: '' }])}>
        + Thêm thuộc tính
      </Button>
      {product && (
        <div className="k-field" style={{ marginTop: 10 }}>
          <label>Ảnh hàng (hiện ở máy bán)</label>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {image ? (
              <img
                src={image}
                alt=""
                style={{ width: 72, height: 72, objectFit: 'contain', border: '1px solid #e5e7eb' }}
              />
            ) : (
              <span className="k-muted">Chưa có ảnh</span>
            )}
            <input
              type="file"
              aria-label="Tải ảnh hàng"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                api
                  .upload<ProductDto>(`/api/v1/catalog/products/${product.id}/image`, file, file.name)
                  .then((r) => {
                    setImage(r.imageUrl ?? null)
                    toast.success('Đã lưu ảnh')
                  })
                  .catch(setErr)
              }}
            />
            {image && (
              <Button
                size="sm"
                onClick={() =>
                  api
                    .put<ProductDto>(`/api/v1/catalog/products/${product.id}/image`, { imageUrl: null })
                    .then(() => setImage(null))
                    .catch(setErr)
                }
              >
                Bỏ ảnh
              </Button>
            )}
          </div>
          <small className="k-muted">JPG, PNG hoặc WebP, tối đa 2 MB.</small>
        </div>
      )}
      <div className="k-field" style={{ marginTop: 10 }}>
        <label>Mô tả</label>
        <textarea
          className="k-textarea"
          value={f.description}
          onChange={(e) => set('description', e.target.value)}
        />
      </div>
    </Modal>
  )
}
