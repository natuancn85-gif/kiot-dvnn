/**
 * Khuyến mại + voucher (Gói 2 — CR-020, học theo nghiệp vụ KiotViet): 4 hình thức — giảm theo tổng hóa đơn, tặng hàng
 * theo tổng hóa đơn, giảm giá hàng / nhóm hàng, mua X tặng Y; thời hạn, chi nhánh, nhóm khách áp dụng. Voucher: đợt
 * phát hành (mệnh giá, hóa đơn tối thiểu), phát hành mã, xem mã đã dùng ở hóa đơn nào, hủy mã chưa dùng.
 */
import { useEffect, useMemo, useState } from 'react'
import type {
  CategoryNode,
  CustomerGroupDto,
  ProductLookupDto,
  PromotionDto,
  PromotionKind,
  PromotionRulesDto,
  VoucherCampaignDto,
  VoucherDto,
} from '@kiot/api-client'
import {
  MultiSelect,
  Badge,
  Button,
  Checkbox,
  DataTable,
  ErrorBanner,
  Field,
  Modal,
  MoneyInput,
  PageHeader,
  PercentInput,
  QtyInput,
  SearchSuggest,
  SelectField,
  TextField,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

export const KIND_LABEL: Record<PromotionKind, string> = {
  INVOICE_DISCOUNT: 'Hóa đơn — giảm giá',
  INVOICE_GIFT: 'Hóa đơn — tặng hàng',
  PRODUCT_DISCOUNT: 'Hàng hóa — giảm giá hàng / nhóm hàng',
  BUY_GET: 'Hàng hóa — mua hàng tặng hàng',
}

/** Ngày (yyyy-mm-dd, giờ VN) ↔ ISO: bắt đầu 00:00, kết thúc 23:59:59. */
const dayOf = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10) : ''
const startIso = (d: string) => (d ? `${d}T00:00:00+07:00` : null)
const endIso = (d: string) => (d ? `${d}T23:59:59+07:00` : null)
const period = (a: string | null, b: string | null) =>
  !a && !b
    ? 'Không thời hạn'
    : `${a ? dayOf(a).split('-').reverse().join('/') : '…'} → ${b ? dayOf(b).split('-').reverse().join('/') : '…'}`
const flat = (n: CategoryNode[], pre = ''): { value: string; label: string }[] =>
  n.flatMap((c) => [{ value: c.id, label: pre + c.name }, ...flat(c.children, pre + '— ')])

type Names = Record<string, string>

/** Ô chọn hàng: gõ mã / tên → chọn; hiện tên hàng đã chọn. */
function ProductPick({
  value,
  names,
  label,
  onPick,
}: {
  value: string | null | undefined
  names: Names
  label: string
  onPick: (p: ProductLookupDto) => void
}) {
  return (
    <div style={{ minWidth: 220 }}>
      {value ? <div className="k-muted">{names[value] ?? value}</div> : null}
      <SearchSuggest<ProductLookupDto>
        ariaLabel={label}
        placeholder={value ? 'Đổi hàng…' : 'Mã / tên hàng'}
        load={(q) =>
          api.get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q }).then((r) => r.items)
        }
        onPick={onPick}
        itemKey={(p) => p.id}
        renderItem={(p) => (
          <span>
            <b>{p.code}</b> {p.fullName}
          </span>
        )}
      />
    </div>
  )
}

const X = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <Button size="sm" aria-label={label} onClick={onClick}>
    ✕
  </Button>
)

function RulesEditor({
  kind,
  rules,
  set,
  names,
  addName,
  categories,
}: {
  kind: PromotionKind
  rules: PromotionRulesDto
  set: (r: PromotionRulesDto) => void
  names: Names
  addName: (p: ProductLookupDto) => void
  categories: { value: string; label: string }[]
}) {
  const row = { display: 'flex', gap: 8, alignItems: 'end', marginBottom: 8, flexWrap: 'wrap' as const }
  if (kind === 'INVOICE_DISCOUNT' || kind === 'INVOICE_GIFT') {
    const tiers = rules.tiers ?? []
    const put = (i: number, t: Partial<(typeof tiers)[number]>) =>
      set({ tiers: tiers.map((x, j) => (j === i ? { ...x, ...t } : x)) })
    return (
      <>
        {tiers.map((t, i) => (
          <div key={i} style={row}>
            <Field label="Tổng tiền hàng từ">
              <MoneyInput
                aria-label={`Mốc ${i + 1}`}
                value={t.minTotal}
                onChange={(v) => put(i, { minTotal: v })}
              />
            </Field>
            {kind === 'INVOICE_DISCOUNT' ? (
              <>
                <SelectField
                  label="Giảm theo"
                  aria-label={`Kiểu giảm ${i + 1}`}
                  value={t.discountRatio !== undefined && t.discountRatio !== null ? 'PCT' : 'VND'}
                  onChange={(v) =>
                    put(
                      i,
                      v === 'PCT'
                        ? { discountRatio: '', discount: null }
                        : { discount: '', discountRatio: null },
                    )
                  }
                  options={[
                    { value: 'VND', label: 'VNĐ' },
                    { value: 'PCT', label: '%' },
                  ]}
                />
                <Field label="Giảm">
                  {t.discountRatio !== undefined && t.discountRatio !== null ? (
                    <PercentInput
                      aria-label={`Giảm % ${i + 1}`}
                      value={t.discountRatio}
                      onChange={(v) => put(i, { discountRatio: v })}
                    />
                  ) : (
                    <MoneyInput
                      aria-label={`Giảm ${i + 1}`}
                      value={t.discount ?? ''}
                      onChange={(v) => put(i, { discount: v })}
                    />
                  )}
                </Field>
              </>
            ) : (
              <>
                <Field label="Hàng tặng">
                  <ProductPick
                    label={`Hàng tặng ${i + 1}`}
                    value={t.gifts?.[0]?.productId}
                    names={names}
                    onPick={(p) => {
                      addName(p)
                      put(i, { gifts: [{ productId: p.id, qty: t.gifts?.[0]?.qty || '1' }] })
                    }}
                  />
                </Field>
                <Field label="SL tặng">
                  <QtyInput
                    aria-label={`SL tặng ${i + 1}`}
                    value={t.gifts?.[0]?.qty ?? '1'}
                    onChange={(v) =>
                      put(i, { gifts: [{ productId: t.gifts?.[0]?.productId ?? '', qty: v }] })
                    }
                    style={{ width: 70 }}
                  />
                </Field>
              </>
            )}
            <X label={`Xóa mốc ${i + 1}`} onClick={() => set({ tiers: tiers.filter((_, j) => j !== i) })} />
          </div>
        ))}
        <Button
          size="sm"
          onClick={() =>
            set({
              tiers: [
                ...tiers,
                { minTotal: '', ...(kind === 'INVOICE_GIFT' ? { gifts: [] } : { discount: '' }) },
              ],
            })
          }
        >
          + Thêm mốc
        </Button>
      </>
    )
  }
  if (kind === 'PRODUCT_DISCOUNT') {
    const items = rules.items ?? []
    const put = (i: number, t: Partial<(typeof items)[number]>) =>
      set({ items: items.map((x, j) => (j === i ? { ...x, ...t } : x)) })
    const mode = (t: (typeof items)[number]) =>
      t.discountRatio !== undefined && t.discountRatio !== null
        ? 'PCT'
        : t.salePrice !== undefined && t.salePrice !== null
          ? 'PRICE'
          : 'VND'
    return (
      <>
        {items.map((t, i) => (
          <div key={i} style={row}>
            <SelectField
              label="Áp cho"
              aria-label={`Áp cho ${i + 1}`}
              value={t.categoryId !== undefined && t.categoryId !== null ? 'CAT' : 'PRODUCT'}
              onChange={(v) =>
                put(
                  i,
                  v === 'CAT'
                    ? { categoryId: categories[0]?.value ?? '', productId: null }
                    : { productId: '', categoryId: null },
                )
              }
              options={[
                { value: 'PRODUCT', label: 'Hàng' },
                { value: 'CAT', label: 'Nhóm hàng' },
              ]}
            />
            {t.categoryId !== undefined && t.categoryId !== null ? (
              <SelectField
                label="Nhóm hàng"
                aria-label={`Nhóm hàng ${i + 1}`}
                value={t.categoryId}
                onChange={(v) => put(i, { categoryId: v })}
                options={categories}
              />
            ) : (
              <Field label="Hàng">
                <ProductPick
                  label={`Hàng ${i + 1}`}
                  value={t.productId}
                  names={names}
                  onPick={(p) => {
                    addName(p)
                    put(i, { productId: p.id })
                  }}
                />
              </Field>
            )}
            <Field label="SL tối thiểu">
              <QtyInput
                aria-label={`SL tối thiểu ${i + 1}`}
                value={t.minQty ?? ''}
                onChange={(v) => put(i, { minQty: v || null })}
                style={{ width: 70 }}
              />
            </Field>
            <SelectField
              label="Hình thức"
              aria-label={`Hình thức ${i + 1}`}
              value={mode(t)}
              onChange={(v) =>
                put(i, {
                  discount: v === 'VND' ? '' : null,
                  discountRatio: v === 'PCT' ? '' : null,
                  salePrice: v === 'PRICE' ? '' : null,
                })
              }
              options={[
                { value: 'VND', label: 'Giảm VNĐ / 1 đơn vị' },
                { value: 'PCT', label: 'Giảm %' },
                { value: 'PRICE', label: 'Đồng giá' },
              ]}
            />
            <Field label="Giá trị">
              {mode(t) === 'PCT' ? (
                <PercentInput
                  aria-label={`Giá trị ${i + 1}`}
                  value={t.discountRatio ?? ''}
                  onChange={(v) => put(i, { discountRatio: v })}
                />
              ) : (
                <MoneyInput
                  aria-label={`Giá trị ${i + 1}`}
                  value={(mode(t) === 'PRICE' ? t.salePrice : t.discount) ?? ''}
                  onChange={(v) => put(i, mode(t) === 'PRICE' ? { salePrice: v } : { discount: v })}
                />
              )}
            </Field>
            <X label={`Xóa dòng ${i + 1}`} onClick={() => set({ items: items.filter((_, j) => j !== i) })} />
          </div>
        ))}
        <Button size="sm" onClick={() => set({ items: [...items, { productId: '', discountRatio: '' }] })}>
          + Thêm hàng / nhóm
        </Button>
      </>
    )
  }
  const bg = rules.buyGet ?? []
  const put = (i: number, t: Partial<(typeof bg)[number]>) =>
    set({ buyGet: bg.map((x, j) => (j === i ? { ...x, ...t } : x)) })
  return (
    <>
      {bg.map((t, i) => (
        <div key={i} style={row}>
          <Field label="Mua hàng">
            <ProductPick
              label={`Hàng mua ${i + 1}`}
              value={t.buyProductId}
              names={names}
              onPick={(p) => (addName(p), put(i, { buyProductId: p.id }))}
            />
          </Field>
          <Field label="SL mua">
            <QtyInput
              aria-label={`SL mua ${i + 1}`}
              value={t.buyQty}
              onChange={(v) => put(i, { buyQty: v })}
              style={{ width: 70 }}
            />
          </Field>
          <Field label="Tặng hàng">
            <ProductPick
              label={`Hàng tặng ${i + 1}`}
              value={t.giftProductId}
              names={names}
              onPick={(p) => (addName(p), put(i, { giftProductId: p.id }))}
            />
          </Field>
          <Field label="SL tặng">
            <QtyInput
              aria-label={`SL tặng ${i + 1}`}
              value={t.giftQty}
              onChange={(v) => put(i, { giftQty: v })}
              style={{ width: 70 }}
            />
          </Field>
          <X label={`Xóa dòng ${i + 1}`} onClick={() => set({ buyGet: bg.filter((_, j) => j !== i) })} />
        </div>
      ))}
      <Button
        size="sm"
        onClick={() =>
          set({ buyGet: [...bg, { buyProductId: '', buyQty: '1', giftProductId: '', giftQty: '1' }] })
        }
      >
        + Thêm điều kiện
      </Button>
    </>
  )
}

/** Mọi hàng nhắc trong quy tắc (để tải tên khi sửa). */
const productIdsOf = (r: PromotionRulesDto) => [
  ...(r.tiers ?? []).flatMap((t) => (t.gifts ?? []).map((g) => g.productId)),
  ...(r.items ?? []).flatMap((t) => (t.productId ? [t.productId] : [])),
  ...(r.buyGet ?? []).flatMap((t) => [t.buyProductId, t.giftProductId]),
]

function BranchChecks({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const s = useSession()
  return (
    <Field label="Chi nhánh áp dụng (không chọn = tất cả)">
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {(s.me?.branches ?? []).map((b) => (
          <Checkbox
            key={b.id}
            label={b.name}
            checked={value.includes(b.id)}
            onChange={(on) => onChange(on ? [...value, b.id] : value.filter((x) => x !== b.id))}
          />
        ))}
      </div>
    </Field>
  )
}

function PromotionForm({
  open,
  promo,
  onClose,
  onSaved,
}: {
  open: boolean
  promo: PromotionDto | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<PromotionKind>('INVOICE_DISCOUNT')
  const [active, setActive] = useState(true)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [branches, setBranches] = useState<string[]>([])
  const [groups, setGroups] = useState<string[]>([])
  const [rules, setRules] = useState<PromotionRulesDto>({})
  const [note, setNote] = useState('')
  const [names, setNames] = useState<Names>({})
  const [cats, setCats] = useState<{ value: string; label: string }[]>([])
  const [allGroups, setAllGroups] = useState<CustomerGroupDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setName(promo?.name ?? '')
    setKind(promo?.kind ?? 'INVOICE_DISCOUNT')
    setActive((promo?.status ?? 'ACTIVE') === 'ACTIVE')
    setFrom(dayOf(promo?.startAt ?? null))
    setTo(dayOf(promo?.endAt ?? null))
    setBranches(promo?.branchIds ?? [])
    setGroups(promo?.customerGroupIds ?? [])
    setRules(promo?.rules ?? { tiers: [{ minTotal: '', discount: '' }] })
    setNote(promo?.note ?? '')
    void api
      .get<CategoryNode[]>('/api/v1/catalog/categories')
      .then((r) => setCats(flat(r)))
      .catch(() => setCats([]))
    void api
      .get<{ items: CustomerGroupDto[] }>('/api/v1/partners/customer-groups')
      .then((r) => setAllGroups(r.items))
      .catch(() => setAllGroups([]))
    const ids = [...new Set(promo ? productIdsOf(promo.rules) : [])]
    void Promise.all(
      ids.map((id) =>
        api
          .get<{ id: string; code: string; fullName: string }>(`/api/v1/catalog/products/${id}`)
          .then((p) => [id, `${p.code} ${p.fullName}`] as const)
          .catch(() => [id, id] as const),
      ),
    ).then((r) => setNames(Object.fromEntries(r)))
  }, [open, promo])
  if (!open) return null
  const body = {
    name: name.trim(),
    kind,
    status: active ? 'ACTIVE' : 'INACTIVE',
    startAt: startIso(from),
    endAt: endIso(to),
    branchIds: branches,
    customerGroupIds: groups,
    rules,
    note: note.trim() || null,
  }
  return (
    <Modal
      open
      wide
      title={promo ? `Sửa khuyến mại ${promo.code}` : 'Thêm chương trình khuyến mại'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            onClick={async () => {
              setErr(null)
              try {
                if (promo) await api.put(`/api/v1/promotions/${promo.id}`, body)
                else await api.post('/api/v1/promotions', body)
                onSaved()
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div
        style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr 1fr', gap: '0 12px', alignItems: 'end' }}
      >
        <TextField label="Tên chương trình *" value={name} onChange={setName} />
        <SelectField
          label="Hình thức"
          value={kind}
          disabled={!!promo}
          onChange={(v) => {
            setKind(v as PromotionKind)
            setRules(
              v === 'PRODUCT_DISCOUNT'
                ? { items: [{ productId: '', discountRatio: '' }] }
                : v === 'BUY_GET'
                  ? { buyGet: [{ buyProductId: '', buyQty: '1', giftProductId: '', giftQty: '1' }] }
                  : {
                      tiers: [{ minTotal: '', ...(v === 'INVOICE_GIFT' ? { gifts: [] } : { discount: '' }) }],
                    },
            )
          }}
          options={(Object.keys(KIND_LABEL) as PromotionKind[]).map((k) => ({
            value: k,
            label: KIND_LABEL[k],
          }))}
        />
        <Field label="Từ ngày">
          <input
            type="date"
            className="k-input"
            aria-label="Từ ngày"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="Đến ngày">
          <input
            type="date"
            className="k-input"
            aria-label="Đến ngày"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
      </div>
      <h4>Điều kiện và ưu đãi</h4>
      <RulesEditor
        kind={kind}
        rules={rules}
        set={setRules}
        names={names}
        addName={(p) => setNames((n) => ({ ...n, [p.id]: `${p.code} ${p.fullName}` }))}
        categories={cats}
      />
      <h4>Phạm vi áp dụng</h4>
      <BranchChecks value={branches} onChange={setBranches} />
      <Field label="Nhóm khách áp dụng (không chọn = mọi khách, kể cả khách lẻ)">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {allGroups.map((g) => (
            <Checkbox
              key={g.id}
              label={g.name}
              checked={groups.includes(g.id)}
              onChange={(on) => setGroups(on ? [...groups, g.id] : groups.filter((x) => x !== g.id))}
            />
          ))}
        </div>
      </Field>
      <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr', gap: '0 12px', alignItems: 'end' }}>
        <TextField label="Ghi chú" value={note} onChange={setNote} />
        <Checkbox label="Đang áp dụng" checked={active} onChange={setActive} />
      </div>
    </Modal>
  )
}

const describe = (p: PromotionDto) => {
  const r = p.rules
  if (p.kind === 'INVOICE_DISCOUNT')
    return (r.tiers ?? [])
      .map(
        (t) =>
          `từ ${formatMoney(t.minTotal)}: giảm ${t.discountRatio ? `${t.discountRatio}%` : formatMoney(t.discount ?? '0')}`,
      )
      .join('; ')
  if (p.kind === 'INVOICE_GIFT')
    return (r.tiers ?? [])
      .map((t) => `từ ${formatMoney(t.minTotal)}: tặng ${t.gifts?.length ?? 0} hàng`)
      .join('; ')
  if (p.kind === 'PRODUCT_DISCOUNT') return `${r.items?.length ?? 0} hàng / nhóm hàng`
  return `${r.buyGet?.length ?? 0} điều kiện mua – tặng`
}

export function PromotionsPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<PromotionDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [status, setStatus] = useState('ACTIVE')
  // Lọc nhiều điều kiện (như KiotViet): hiệu lực, hình thức (chọn nhiều), tìm mã / tên.
  const [validity, setValidity] = useState('')
  const [kinds, setKinds] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [form, setForm] = useState<{ promo: PromotionDto | null } | null>(null)
  const load = () =>
    api
      .get<{ items: PromotionDto[] }>('/api/v1/promotions', {
        ...(status ? { status } : {}),
        ...(validity ? { validity } : {}),
        ...(kinds.length ? { kind: kinds.join(',') } : {}),
        ...(q.trim() ? { q: q.trim() } : {}),
      })
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    const t = setTimeout(() => void load(), 200)
    return () => clearTimeout(t)
  }, [status, validity, kinds.join(','), q, s.branchId])
  const now = Date.now()
  return (
    <div className="k-page">
      <PageHeader
        title="Khuyến mại"
        actions={
          <span style={{ display: 'flex', gap: 8 }}>
            <SelectField
              aria-label="Trạng thái"
              value={status}
              onChange={setStatus}
              options={[
                { value: 'ACTIVE', label: 'Đang áp dụng' },
                { value: 'INACTIVE', label: 'Ngừng' },
                { value: '', label: 'Tất cả' },
              ]}
            />
            {s.can('marketing.promotion.manage') && (
              <Button variant="primary" onClick={() => setForm({ promo: null })}>
                + Khuyến mại
              </Button>
            )}
          </span>
        }
      />
      <ErrorBanner error={err} />
      <DataTable
        id="promotions"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 220 }}
              placeholder="Tìm mã, tên chương trình"
              aria-label="Tìm khuyến mại"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="k-select"
              aria-label="Hiệu lực"
              value={validity}
              onChange={(e) => setValidity(e.target.value)}
            >
              <option value="">Hiệu lực: tất cả</option>
              <option value="valid">Còn hiệu lực</option>
              <option value="expired">Hết hiệu lực</option>
            </select>
            <MultiSelect
              label="Hình thức"
              options={Object.entries(KIND_LABEL).map(([k, v]) => ({ value: k, label: v }))}
              value={kinds}
              onChange={setKinds}
            />
          </>
        }
        rows={rows}
        rowKey={(p) => p.id}
        onRowClick={(p) => s.can('marketing.promotion.manage') && setForm({ promo: p })}
        columns={[
          { key: 'code', title: 'Mã', width: 110 },
          { key: 'name', title: 'Tên chương trình' },
          { key: 'kind', title: 'Hình thức', width: 260, render: (p) => KIND_LABEL[p.kind] },
          { key: 'rules', title: 'Ưu đãi', render: describe },
          { key: 'period', title: 'Thời gian', width: 200, render: (p) => period(p.startAt, p.endAt) },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 130,
            render: (p) =>
              p.status !== 'ACTIVE' ? (
                <Badge>Ngừng</Badge>
              ) : p.endAt && new Date(p.endAt).getTime() < now ? (
                <Badge tone="warning">Hết hạn</Badge>
              ) : (
                <Badge tone="success">Đang áp dụng</Badge>
              ),
          },
        ]}
      />
      <PromotionForm
        open={!!form}
        promo={form?.promo ?? null}
        onClose={() => setForm(null)}
        onSaved={() => {
          setForm(null)
          toast.success('Đã lưu khuyến mại — máy bán nhận sau lần đồng bộ tới')
          void load()
        }}
      />
    </div>
  )
}

// ───────────── Voucher ─────────────
function CampaignForm({
  open,
  camp,
  onClose,
  onSaved,
}: {
  open: boolean
  camp: VoucherCampaignDto | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [min, setMin] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [branches, setBranches] = useState<string[]>([])
  const [active, setActive] = useState(true)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setName(camp?.name ?? '')
    setValue(camp?.value ?? '')
    setMin(camp && camp.minInvoiceTotal !== '0' ? camp.minInvoiceTotal : '')
    setFrom(dayOf(camp?.startAt ?? null))
    setTo(dayOf(camp?.endAt ?? null))
    setBranches(camp?.branchIds ?? [])
    setActive((camp?.status ?? 'ACTIVE') === 'ACTIVE')
  }, [open, camp])
  if (!open) return null
  const body = {
    name: name.trim(),
    value,
    minInvoiceTotal: min || '0',
    startAt: startIso(from),
    endAt: endIso(to),
    branchIds: branches,
    status: active ? 'ACTIVE' : 'INACTIVE',
  }
  return (
    <Modal
      open
      title={camp ? `Sửa đợt ${camp.code}` : 'Thêm đợt phát hành voucher'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!name.trim() || !value}
            onClick={async () => {
              setErr(null)
              try {
                if (camp) await api.put(`/api/v1/promotions/voucher-campaigns/${camp.id}`, body)
                else await api.post('/api/v1/promotions/voucher-campaigns', body)
                onSaved()
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <TextField label="Tên đợt *" value={name} onChange={setName} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
        <Field label="Mệnh giá *">
          <MoneyInput aria-label="Mệnh giá" value={value} onChange={setValue} />
        </Field>
        <Field label="Áp dụng cho hóa đơn từ">
          <MoneyInput aria-label="Hóa đơn tối thiểu" value={min} onChange={setMin} />
        </Field>
        <Field label="Từ ngày">
          <input
            type="date"
            className="k-input"
            aria-label="Từ ngày"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="Đến ngày">
          <input
            type="date"
            className="k-input"
            aria-label="Đến ngày"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
      </div>
      <BranchChecks value={branches} onChange={setBranches} />
      <Checkbox label="Đang áp dụng" checked={active} onChange={setActive} />
    </Modal>
  )
}

const V_STATUS: Record<VoucherDto['status'], { label: string; tone?: 'success' | 'info' }> = {
  ISSUED: { label: 'Chưa dùng', tone: 'info' },
  USED: { label: 'Đã dùng', tone: 'success' },
  CANCELLED: { label: 'Đã hủy' },
}

function VoucherCodes({
  camp,
  onClose,
  onChanged,
}: {
  camp: VoucherCampaignDto | null
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<VoucherDto[]>([])
  const [count, setCount] = useState('10')
  const [typed, setTyped] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const load = () =>
    camp &&
    api
      .get<{ items: VoucherDto[] }>(`/api/v1/promotions/voucher-campaigns/${camp.id}/vouchers`)
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    setErr(null)
    setRows([])
    void load()
  }, [camp])
  const canManage = s.can('marketing.voucher.manage')
  const issue = async (body: { count?: number; codes?: string[] }) => {
    setErr(null)
    try {
      const r = await api.post<{ items: VoucherDto[] }>(
        `/api/v1/promotions/voucher-campaigns/${camp!.id}/vouchers`,
        body,
      )
      toast.success(`Đã phát hành ${r.items.length} mã`)
      setTyped('')
      void load()
      onChanged()
    } catch (e) {
      setErr(e)
    }
  }
  const csv = useMemo(
    () =>
      [
        'Mã,Trạng thái,Hóa đơn',
        ...rows.map((v) => `${v.code},${V_STATUS[v.status].label},${v.usedInvoiceCode ?? ''}`),
      ].join('\n'),
    [rows],
  )
  if (!camp) return null
  return (
    <Modal open wide title={`Mã voucher — ${camp.name} (${formatMoney(camp.value)})`} onClose={onClose}>
      <ErrorBanner error={err} />
      {canManage && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
          <Field label="Phát hành ngẫu nhiên">
            <QtyInput
              aria-label="Số mã"
              maxScale={0}
              value={count}
              onChange={setCount}
              style={{ width: 80 }}
            />
          </Field>
          <Button onClick={() => void issue({ count: Number.parseInt(count || '0', 10) })}>Tạo mã</Button>
          <TextField label="hoặc nhập mã (cách nhau dấu phẩy)" value={typed} onChange={setTyped} />
          <Button
            disabled={!typed.trim()}
            onClick={() =>
              void issue({
                codes: typed
                  .split(/[,\s]+/)
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          >
            Thêm mã
          </Button>
          <a
            className="k-btn k-btn--sm"
            download={`voucher-${camp.code}.csv`}
            href={`data:text/csv;charset=utf-8,${encodeURIComponent('﻿' + csv)}`}
          >
            Tải danh sách
          </a>
        </div>
      )}
      <DataTable
        id="vouchers"
        rows={rows}
        rowKey={(v) => v.id}
        columns={[
          { key: 'code', title: 'Mã voucher', width: 160 },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 120,
            render: (v) => <Badge tone={V_STATUS[v.status].tone}>{V_STATUS[v.status].label}</Badge>,
          },
          { key: 'usedInvoiceCode', title: 'Dùng ở hóa đơn', render: (v) => v.usedInvoiceCode ?? '' },
          {
            key: 'actions',
            title: '',
            width: 90,
            render: (v) =>
              canManage &&
              v.status === 'ISSUED' && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    try {
                      await api.post(`/api/v1/promotions/vouchers/${v.id}/cancel`, {})
                      void load()
                      onChanged()
                    } catch (e) {
                      toast.error(e)
                    }
                  }}
                >
                  Hủy
                </Button>
              ),
          },
        ]}
      />
    </Modal>
  )
}

export function VouchersPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<VoucherCampaignDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [form, setForm] = useState<{ camp: VoucherCampaignDto | null } | null>(null)
  const [codes, setCodes] = useState<VoucherCampaignDto | null>(null)
  const load = () =>
    api
      .get<{ items: VoucherCampaignDto[] }>('/api/v1/promotions/voucher-campaigns')
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId])
  return (
    <div className="k-page">
      <PageHeader
        title="Voucher"
        actions={
          s.can('marketing.voucher.manage') && (
            <Button variant="primary" onClick={() => setForm({ camp: null })}>
              + Đợt phát hành
            </Button>
          )
        }
      />
      <ErrorBanner error={err} />
      <DataTable
        id="voucher-campaigns"
        rows={rows}
        rowKey={(c) => c.id}
        onRowClick={(c) => setCodes(c)}
        columns={[
          { key: 'code', title: 'Mã đợt', width: 110 },
          { key: 'name', title: 'Tên đợt' },
          {
            key: 'value',
            title: 'Mệnh giá',
            align: 'right',
            width: 120,
            render: (c) => formatMoney(c.value),
          },
          {
            key: 'minInvoiceTotal',
            title: 'Hóa đơn từ',
            align: 'right',
            width: 120,
            render: (c) => formatMoney(c.minInvoiceTotal),
          },
          { key: 'period', title: 'Thời gian', width: 200, render: (c) => period(c.startAt, c.endAt) },
          { key: 'issued', title: 'Đã phát hành', align: 'right', width: 120 },
          { key: 'used', title: 'Đã dùng', align: 'right', width: 100 },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 120,
            render: (c) =>
              c.status === 'ACTIVE' ? <Badge tone="success">Đang áp dụng</Badge> : <Badge>Ngừng</Badge>,
          },
          {
            key: 'actions',
            title: '',
            width: 80,
            render: (c) =>
              s.can('marketing.voucher.manage') && (
                <span onClick={(e) => e.stopPropagation()}>
                  <Button size="sm" onClick={() => setForm({ camp: c })}>
                    Sửa
                  </Button>
                </span>
              ),
          },
        ]}
      />
      <CampaignForm
        open={!!form}
        camp={form?.camp ?? null}
        onClose={() => setForm(null)}
        onSaved={() => {
          setForm(null)
          toast.success('Đã lưu đợt voucher')
          void load()
        }}
      />
      <VoucherCodes camp={codes} onClose={() => setCodes(null)} onChanged={() => void load()} />
    </div>
  )
}
