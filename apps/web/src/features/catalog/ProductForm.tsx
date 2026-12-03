import { useEffect, useState } from 'react'
import type { NamedDto, ProductDto } from '@kiot/api-client'
import {
  Button,
  Checkbox,
  ErrorBanner,
  Field,
  Modal,
  PriceInput,
  QtyInput,
  SelectField,
  TextField,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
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
  type: 'GOODS' | 'SERVICE'
  categoryId: string
  brandId: string
  unitName: string
  basePrice: string
  vatRateSale: string
  minQty: string
  maxQty: string
  description: string
  allowsSale: boolean
  barcodes: string
  attributes: { name: string; value: string }[]
  units: UnitRow[]
}

const fromProduct = (p?: ProductDto): FormState => ({
  code: p?.code ?? '',
  barcode: p?.barcode ?? '',
  name: p?.name ?? '',
  type: p?.type === 'SERVICE' ? 'SERVICE' : 'GOODS',
  categoryId: p?.categoryId ?? '',
  brandId: p?.brandId ?? '',
  unitName: p?.unitName ?? '',
  basePrice: p ? p.basePrice : '',
  vatRateSale: p?.vatRateSale ?? '',
  minQty: p?.minQty ?? '',
  maxQty: p?.maxQty ?? '',
  description: p?.description ?? '',
  allowsSale: p?.allowsSale ?? true,
  barcodes: (p?.barcodes ?? []).join(', '),
  attributes: p?.attributes ?? [],
  units: (p?.units ?? []).map((u) => ({
    id: u.id,
    unitName: u.unitName,
    conversionValue: u.conversionValue,
    basePrice: u.basePrice,
    barcode: u.barcode ?? '',
  })),
})

/** Thêm / sửa hàng hóa (đơn vị quy đổi, mã vạch, thuộc tính). Mọi ô số dùng ô nhập chuỗi của @kiot/ui. */
export function ProductForm({
  open,
  product,
  onClose,
  onSaved,
}: {
  open: boolean
  product?: ProductDto
  onClose: () => void
  onSaved: (p: ProductDto) => void
}) {
  const toast = useToast()
  const [f, setF] = useState<FormState>(fromProduct(product))
  const [cats, setCats] = useState<{ id: string; label: string }[]>([])
  const [brands, setBrands] = useState<NamedDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setImage(product?.imageUrl ?? null)
    setF(fromProduct(product))
    setErr(null)
    void loadCategories().then((c) => setCats(flattenCategories(c)))
    void api.get<{ items: NamedDto[] }>('/api/v1/catalog/brands').then((r) => setBrands(r.items))
  }, [open, product])
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }))
  const save = async () => {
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
        allowsSale: f.allowsSale,
        barcodes: f.barcodes
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        attributes: f.attributes.filter((a) => a.name && a.value),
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
      toast.success(product ? 'Đã lưu hàng hóa' : `Đã tạo ${r.code}`)
      onSaved(r)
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
      title={product ? `Sửa hàng ${product.code}` : 'Thêm hàng hóa'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button variant="primary" disabled={busy || !f.name || !f.categoryId} onClick={save}>
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="k-grid2">
        <TextField label="Mã hàng (để trống = tự sinh)" value={f.code} onChange={(v) => set('code', v)} />
        <TextField label="Mã vạch" value={f.barcode} onChange={(v) => set('barcode', v)} />
        <TextField label="Tên hàng *" value={f.name} onChange={(v) => set('name', v)} />
        <SelectField
          label="Nhóm hàng *"
          value={f.categoryId}
          onChange={(v) => set('categoryId', v)}
          options={cats.map((c) => ({ value: c.id, label: c.label }))}
          placeholder="— Chọn nhóm —"
        />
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
      </div>
      <Checkbox
        label="Bán trực tiếp (hiện trên màn hình bán hàng)"
        checked={f.allowsSale}
        onChange={(v) => set('allowsSale', v)}
      />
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
