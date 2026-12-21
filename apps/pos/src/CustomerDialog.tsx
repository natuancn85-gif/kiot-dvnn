/**
 * F4 — chọn khách của chi nhánh đang làm (QĐ-09) trên danh mục đệm.
 * KV01 (giống KiotViet): danh sách hiện thêm SĐT, địa chỉ, sinh nhật, nợ; "+ Thêm" mở form đầy đủ (mã, tên, SĐT, SĐT phụ,
 * sinh nhật, giới tính, email, loại khách, công ty, MST, địa chỉ, khu vực, phường/xã, nhóm, ghi chú); ✎ sửa khách (cần mạng).
 * Mất mạng (S19): tạo "khách tạm" trên máy chỉ với tên + SĐT (id do máy sinh) — khi gửi hóa đơn, máy chủ tạo khách thật cùng id
 * hoặc gộp vào khách trùng SĐT trong chi nhánh; thông tin khác bổ sung sau ở trang quản lý.
 * Không chọn = Khách lẻ (QĐ-13: không nợ, không giữ tiền).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CustomerDto } from '@kiot/api-client'
import { Button, Checkbox, ErrorBanner, Modal, SelectField, TextField, formatMoney } from '@kiot/ui'
import { api } from './api'
import type { Catalog, PosCustomer } from './catalog'
import { fold } from './catalog'
import { db } from './db'

type Form = Record<
  | 'code'
  | 'name'
  | 'phone'
  | 'subPhone'
  | 'birthDate'
  | 'gender'
  | 'email'
  | 'type'
  | 'organization'
  | 'taxCode'
  | 'address'
  | 'area'
  | 'ward'
  | 'note',
  string
> & { groupIds: string[] }

export const EMPTY_CUSTOMER: Form = {
  code: '',
  name: '',
  phone: '',
  subPhone: '',
  birthDate: '',
  gender: '',
  email: '',
  type: 'PERSON',
  organization: '',
  taxCode: '',
  address: '',
  area: '',
  ward: '',
  note: '',
  groupIds: [],
}
const nul = (v: string) => (v.trim() ? v.trim() : null)

/** Thân lệnh tạo / sửa khách từ form (giữ nguyên các trường form không có — hạn mức nợ, HĐĐT… — khi sửa). */
export function customerBody(f: Form, base?: CustomerDto | null): Record<string, unknown> {
  return {
    ...(base
      ? {
          idNumber: base.idNumber,
          passport: base.passport,
          facebook: base.facebook,
          einvoiceInfo: base.einvoiceInfo,
          ownerUserId: base.ownerUserId,
          debtLimit: base.debtLimit,
          debtDaysLimit: base.debtDaysLimit,
        }
      : {}),
    code: f.code.trim() || undefined,
    name: f.name.trim(),
    phone: nul(f.phone),
    subPhone: nul(f.subPhone),
    birthDate: nul(f.birthDate),
    gender: f.gender || null,
    email: nul(f.email),
    type: f.type === 'ORGANIZATION' ? 'ORGANIZATION' : 'PERSON',
    organization: nul(f.organization),
    taxCode: nul(f.taxCode),
    address: nul(f.address),
    area: nul(f.area),
    ward: nul(f.ward),
    groupIds: f.groupIds,
    note: nul(f.note),
  }
}

const fromDto = (c: CustomerDto): Form => ({
  code: c.code,
  name: c.name,
  phone: c.phone ?? '',
  subPhone: c.subPhone ?? '',
  birthDate: c.birthDate ?? '',
  gender: c.gender ?? '',
  email: c.email ?? '',
  type: c.type,
  organization: c.organization ?? '',
  taxCode: c.taxCode ?? '',
  address: c.address ?? '',
  area: c.area ?? '',
  ward: c.ward ?? '',
  note: c.note ?? '',
  groupIds: c.groupIds ?? [],
})

const toPos = (c: CustomerDto): PosCustomer => ({
  id: c.id,
  code: c.code,
  name: c.name,
  phone: c.phone,
  subPhone: c.subPhone,
  debt: c.debt ?? '0',
  points: c.points ?? '0',
  debtLimit: c.debtLimit,
  debtDaysLimit: c.debtDaysLimit,
  oldestOpenDebtAt: null,
  groupIds: c.groupIds ?? [],
  address: c.address,
  birthDate: c.birthDate,
  search: fold(`${c.code} ${c.name} ${c.phone ?? ''} ${c.subPhone ?? ''}`),
})

const dmy = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

export function CustomerDialog({
  open,
  catalog,
  onClose,
  onPick,
  canCreate,
  canEdit = false,
  online = true,
}: {
  open: boolean
  catalog: Catalog
  onClose: () => void
  onPick: (c: PosCustomer | null) => void
  canCreate: boolean
  canEdit?: boolean
  online?: boolean
}) {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  /** null = đang tìm; 'new' = thêm; CustomerDto = sửa khách đó. */
  const [editing, setEditing] = useState<'new' | CustomerDto | null>(null)
  const [f, setF] = useState<Form>(EMPTY_CUSTOMER)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // Xóa ô khi ĐÓNG hộp: xóa lúc mở chạy sau khi hộp đã hiện → số điện thoại gõ / quét nhanh ngay sau F4 bị mất.
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0)
    else {
      setQ('')
      setEditing(null)
      setErr(null)
    }
  }, [open])
  const list = useMemo(() => catalog.searchCustomers(q), [catalog, q])
  const set = (k: keyof Omit<Form, 'groupIds'>) => (v: string) => setF((x) => ({ ...x, [k]: v }))

  const startAdd = () => {
    setErr(null)
    setF({
      ...EMPTY_CUSTOMER,
      name: /\d/.test(q) ? '' : q.trim(),
      phone: /^[\d\s.+-]+$/.test(q.trim()) ? q.trim() : '',
    })
    setEditing('new')
  }
  const startEdit = async (c: PosCustomer) => {
    setErr(null)
    setBusy(true)
    try {
      const dto = await api.get<CustomerDto>(`/api/v1/partners/customers/${c.id}`)
      setF(fromDto(dto))
      setEditing(dto)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  const saveOffline = async () => {
    const id = crypto.randomUUID()
    const ph = f.phone.trim().replace(/[\s.-]/g, '') || null
    if (ph && [...catalog.customers.values()].some((c) => c.phone === ph))
      throw new Error(`SĐT ${ph} đã có khách — tìm và chọn khách đó`)
    const row = {
      id,
      code: 'KH tạm',
      branch_id: catalog.branchId,
      name: f.name.trim(),
      phone: ph,
      status: 'ACTIVE',
      temp: true,
    }
    await db.rows.put({ k: `customers|${id}`, entity: 'customers', data: row })
    const pc: PosCustomer = {
      id,
      code: 'KH tạm',
      name: row.name,
      phone: ph,
      subPhone: null,
      debt: '0',
      points: '0',
      debtLimit: null,
      debtDaysLimit: null,
      oldestOpenDebtAt: null,
      groupIds: [],
      search: fold(`${row.name} ${ph ?? ''}`),
      temp: true,
    }
    catalog.customers.set(id, pc)
    onPick(pc)
  }

  const save = async () => {
    setBusy(true)
    setErr(null)
    try {
      if (editing === 'new' && !online) return await saveOffline()
      const base = editing !== 'new' ? editing : null
      const c = base
        ? await api.put<CustomerDto>(`/api/v1/partners/customers/${base.id}`, customerBody(f, base))
        : await api.post<CustomerDto>('/api/v1/partners/customers', customerBody(f))
      const pc = toPos(c)
      const old = catalog.customers.get(pc.id)
      if (old) pc.oldestOpenDebtAt = old.oldestOpenDebtAt
      catalog.customers.set(pc.id, pc)
      onPick(pc)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  const full = online // mất mạng: chỉ tên + SĐT
  return (
    <Modal
      open={open}
      wide={!!editing && full}
      title={
        editing === 'new'
          ? 'Thêm khách hàng'
          : editing
            ? `Sửa khách hàng ${editing.code}`
            : 'Chọn khách hàng (F4)'
      }
      onClose={onClose}
    >
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <ErrorBanner error={err} />
          {!full && (
            <p className="k-muted" style={{ marginTop: 0 }}>
              Đang mất mạng: lưu tạm tên + số điện thoại trên máy; các thông tin khác bổ sung sau ở trang quản
              lý.
            </p>
          )}
          <div className="p-cust-form">
            {full && (
              <TextField
                label="Mã khách hàng"
                placeholder="Tự sinh nếu bỏ trống"
                value={f.code}
                onChange={set('code')}
                name="customerCode"
              />
            )}
            <TextField
              label="Tên khách hàng *"
              value={f.name}
              onChange={set('name')}
              autoFocus
              name="customerName"
            />
            <TextField
              label="Điện thoại *"
              value={f.phone}
              onChange={set('phone')}
              inputMode="tel"
              name="customerPhone"
            />
            {full && (
              <>
                <TextField
                  label="SĐT phụ"
                  value={f.subPhone}
                  onChange={set('subPhone')}
                  inputMode="tel"
                  name="customerSubPhone"
                />
                <TextField
                  label="Ngày sinh"
                  type="date"
                  value={f.birthDate}
                  onChange={set('birthDate')}
                  name="customerBirthDate"
                />
                <SelectField
                  label="Giới tính"
                  value={f.gender}
                  onChange={set('gender')}
                  placeholder="—"
                  options={[
                    { value: 'MALE', label: 'Nam' },
                    { value: 'FEMALE', label: 'Nữ' },
                    { value: 'OTHER', label: 'Khác' },
                  ]}
                />
                <TextField
                  label="Email"
                  type="email"
                  value={f.email}
                  onChange={set('email')}
                  name="customerEmail"
                />
                <SelectField
                  label="Loại khách"
                  value={f.type}
                  onChange={set('type')}
                  options={[
                    { value: 'PERSON', label: 'Cá nhân' },
                    { value: 'ORGANIZATION', label: 'Công ty / hộ kinh doanh' },
                  ]}
                />
                {f.type === 'ORGANIZATION' && (
                  <>
                    <TextField
                      label="Tên công ty"
                      value={f.organization}
                      onChange={set('organization')}
                      name="customerOrg"
                    />
                    <TextField
                      label="Mã số thuế"
                      value={f.taxCode}
                      onChange={set('taxCode')}
                      name="customerTaxCode"
                    />
                  </>
                )}
                <TextField
                  label="Địa chỉ"
                  value={f.address}
                  onChange={set('address')}
                  name="customerAddress"
                />
                <TextField label="Khu vực" value={f.area} onChange={set('area')} name="customerArea" />
                <TextField label="Phường/Xã" value={f.ward} onChange={set('ward')} name="customerWard" />
                <TextField label="Ghi chú" value={f.note} onChange={set('note')} name="customerNote" />
              </>
            )}
          </div>
          {full && catalog.customerGroups.length > 0 && (
            <fieldset className="p-cust-groups">
              <legend>Nhóm khách</legend>
              {catalog.customerGroups.map((g) => (
                <Checkbox
                  key={g.id}
                  label={g.name}
                  checked={f.groupIds.includes(g.id)}
                  onChange={(on) =>
                    setF((x) => ({
                      ...x,
                      groupIds: on ? [...x.groupIds, g.id] : x.groupIds.filter((y) => y !== g.id),
                    }))
                  }
                />
              ))}
            </fieldset>
          )}
          <div className="p-row" style={{ justifyContent: 'flex-end' }}>
            <Button type="button" onClick={() => setEditing(null)}>
              Quay lại
            </Button>
            <Button variant="primary" type="submit" disabled={!f.name.trim() || busy}>
              Lưu và chọn
            </Button>
          </div>
        </form>
      ) : (
        <>
          <ErrorBanner error={err} />
          <div className="p-row">
            <input
              ref={input}
              className="k-input"
              style={{ flex: 1 }}
              aria-label="Tìm khách hàng"
              placeholder="Tên, mã, số điện thoại"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setIdx(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setIdx((i) => Math.min(i + 1, list.length - 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setIdx((i) => Math.max(i - 1, 0))
                } else if (e.key === 'Enter' && list[idx]) {
                  e.preventDefault()
                  onPick(list[idx]!)
                }
              }}
            />
            {canCreate && (
              <Button onClick={startAdd} aria-label="Thêm khách hàng">
                + Thêm
              </Button>
            )}
          </div>
          <div className="p-cust-list" role="listbox">
            {list.map((c, i) => (
              <div
                key={c.id}
                role="option"
                aria-selected={i === idx}
                className="k-suggest__item p-cust-item"
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).closest('[data-edit]')) return
                  onPick(c)
                }}
              >
                <div>
                  <b>{c.name}</b> <span className="k-muted">{c.code}</span>
                  {c.debt !== '0' && c.debt !== '0.00' && (
                    <span className="p-debt"> · nợ {formatMoney(c.debt)}</span>
                  )}
                </div>
                <div className="k-muted p-cust-sub">
                  {[c.phone, c.subPhone, c.birthDate ? `SN ${dmy(c.birthDate)}` : null, c.address]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {canEdit && online && !c.temp && (
                  <button
                    type="button"
                    data-edit
                    className="p-cust-edit"
                    aria-label={`Sửa ${c.name}`}
                    title="Sửa thông tin khách"
                    disabled={busy}
                    onClick={() => void startEdit(c)}
                  >
                    ✎
                  </button>
                )}
              </div>
            ))}
            {q && !list.length && (
              <div className="k-muted">
                Không tìm thấy khách ở chi nhánh này.
                {canCreate && (
                  <>
                    {' '}
                    <button type="button" className="p-link" onClick={startAdd}>
                      Thêm khách mới
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="p-row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <Button onClick={() => onPick(null)}>Khách lẻ</Button>
          </div>
        </>
      )}
    </Modal>
  )
}
