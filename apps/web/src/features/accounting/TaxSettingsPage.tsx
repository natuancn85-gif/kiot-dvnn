/**
 * Thiết lập thuế (CR-037): thông tin người nộp thuế của chi nhánh đang làm việc (mỗi chi nhánh = 1 địa điểm kinh doanh),
 * cách tính thuế TNCN, ngành nghề mặc định + ngành nghề theo nhóm hàng (quyết định tỷ lệ % thuế).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, ErrorBanner, PageHeader, SelectField, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import type { CategoryGroups, GroupCode, TaxProfile } from './types'
import './accounting.css'

const pct = (v: string) => `${v.replace('.', ',')}%`

export function TaxSettingsPage() {
  const { can } = useSession()
  const toast = useToast()
  const [p, setP] = useState<TaxProfile | null>(null)
  const [cg, setCg] = useState<CategoryGroups | null>(null)
  const [changes, setChanges] = useState<Record<string, GroupCode | null>>({})
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const edit = can('accounting.tax.manage')

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        api.get<TaxProfile>('/api/v1/accounting/tax-profile'),
        api.get<CategoryGroups>('/api/v1/accounting/tax-groups'),
      ])
      setP(a)
      setCg(b)
      setChanges({})
    } catch (e) {
      setErr(e)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const groupOpts = useMemo(
    () =>
      (cg?.groups ?? []).map((g) => ({
        value: g.code,
        label: `${g.label} — GTGT ${pct(g.vatRate)}, TNCN ${pct(g.pitRate)}`,
      })),
    [cg],
  )
  // Cây nhóm hàng: nhóm cha trước, nhóm con thụt vào.
  const tree = useMemo(() => {
    const cats = cg?.categories ?? []
    const out: { id: string; name: string; depth: number }[] = []
    const walk = (parent: string | null, depth: number) => {
      for (const c of cats.filter((x) => x.parentId === parent)) {
        out.push({ id: c.id, name: c.name, depth })
        if (depth < 10) walk(c.id, depth + 1)
      }
    }
    walk(null, 0)
    return out
  }, [cg])

  if (!p || !cg)
    return (
      <div className="k-page">
        <ErrorBanner error={err} />
      </div>
    )
  const set = (k: keyof TaxProfile, v: string) => setP({ ...p, [k]: v })
  const save = async () => {
    setBusy(true)
    setErr(null)
    try {
      await api.put('/api/v1/accounting/tax-profile', {
        taxpayerType: p.taxpayerType,
        hkdMethod: p.hkdMethod,
        taxpayerName: p.taxpayerName,
        taxCode: p.taxCode,
        address: p.address,
        phone: p.phone,
        email: p.email,
        bankAccount: p.bankAccount,
        taxOffice: p.taxOffice,
        defaultGroup: p.defaultGroup,
      })
      const items = Object.entries(changes).map(([categoryId, groupCode]) => ({ categoryId, groupCode }))
      if (items.length) await api.put('/api/v1/accounting/tax-groups', { items })
      toast.success('Đã lưu thiết lập thuế')
      await load()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const byId = new Map(cg.categories.map((c) => [c.id, c]))
  const effective = (id: string): GroupCode => {
    let cur: string | null = id
    for (let i = 0; cur && i < 20; i++) {
      const g = cur in changes ? changes[cur] : byId.get(cur)?.groupCode
      if (g) return g
      cur = byId.get(cur)?.parentId ?? null
    }
    return p.defaultGroup
  }
  const label = (g: GroupCode) => cg.groups.find((x) => x.code === g)?.label ?? g

  return (
    <div className="k-page">
      <PageHeader
        title={`Thiết lập thuế — ${p.branchName}`}
        actions={
          edit ? (
            <Button variant="primary" disabled={busy} onClick={() => void save()}>
              Lưu
            </Button>
          ) : undefined
        }
      />
      <ErrorBanner error={err} />
      <h2 className="k-acc-section">Người nộp thuế</h2>
      <fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="k-acc-form">
          <SelectField
            label="Loại hình"
            value={p.taxpayerType}
            onChange={(v) => set('taxpayerType', v)}
            options={[
              { value: 'HOUSEHOLD', label: 'Hộ kinh doanh / cá nhân kinh doanh' },
              { value: 'ENTERPRISE', label: 'Doanh nghiệp (dùng phần mềm kế toán riêng)' },
            ]}
          />
          <SelectField
            label="Cách tính thuế TNCN"
            value={p.hkdMethod}
            onChange={(v) => set('hkdMethod', v)}
            options={[
              { value: 'RATE', label: 'Theo tỷ lệ % trên doanh thu (doanh thu ≤ 3 tỷ)' },
              { value: 'PROFIT', label: 'Theo lợi nhuận (doanh thu − chi phí)' },
            ]}
          />
          <TextField
            label="Tên người nộp thuế"
            value={p.taxpayerName ?? ''}
            onChange={(v) => set('taxpayerName', v)}
          />
          <TextField
            label="Mã số thuế"
            value={p.taxCode ?? ''}
            inputMode="numeric"
            placeholder="10 số / 12 số định danh"
            onChange={(v) => set('taxCode', v)}
          />
          <TextField label="Địa chỉ kinh doanh" value={p.address ?? ''} onChange={(v) => set('address', v)} />
          <TextField
            label="Cơ quan thuế quản lý"
            value={p.taxOffice ?? ''}
            onChange={(v) => set('taxOffice', v)}
          />
          <TextField label="Điện thoại" value={p.phone ?? ''} onChange={(v) => set('phone', v)} />
          <TextField label="Email" value={p.email ?? ''} type="email" onChange={(v) => set('email', v)} />
          <TextField
            label="Tài khoản ngân hàng"
            value={p.bankAccount ?? ''}
            onChange={(v) => set('bankAccount', v)}
          />
          <SelectField
            label="Ngành nghề mặc định"
            value={p.defaultGroup}
            onChange={(v) => set('defaultGroup', v)}
            options={groupOpts}
          />
        </div>
      </fieldset>
      <ul className="k-acc-notes">
        <li>
          Doanh thu năm từ 500 triệu đồng trở xuống: không phải nộp thuế GTGT, TNCN (chỉ thông báo doanh thu).
        </li>
        <li>
          Trên 500 triệu: GTGT = doanh thu × tỷ lệ theo ngành; TNCN theo tỷ lệ được trừ 500 triệu/năm, hoặc
          15% lợi nhuận.
        </li>
        <li>Trên 3 tỷ: TNCN bắt buộc tính theo lợi nhuận (17%; trên 50 tỷ: 20%).</li>
      </ul>

      <h2 className="k-acc-section">Ngành nghề theo nhóm hàng</h2>
      <p className="k-muted">
        Nhóm chưa gán theo nhóm cha, rồi theo ngành mặc định. Ngành quyết định tỷ lệ % thuế trên sổ và tờ
        khai.
      </p>
      <div className="k-table-wrap">
        <table className="k-table" data-testid="category-groups">
          <thead>
            <tr>
              <th>Nhóm hàng</th>
              <th style={{ width: 380 }}>Ngành nghề tính thuế</th>
              <th>Đang áp dụng</th>
            </tr>
          </thead>
          <tbody>
            {tree.map((c) => {
              const own = c.id in changes ? changes[c.id] : (byId.get(c.id)?.groupCode ?? null)
              return (
                <tr key={c.id}>
                  <td style={{ paddingLeft: 12 + c.depth * 20 }}>{c.name}</td>
                  <td>
                    <select
                      className="k-select"
                      aria-label={`Ngành của ${c.name}`}
                      disabled={!edit}
                      value={own ?? ''}
                      onChange={(e) =>
                        setChanges({ ...changes, [c.id]: (e.target.value || null) as GroupCode | null })
                      }
                    >
                      <option value="">— Theo nhóm cha / mặc định —</option>
                      {groupOpts.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="k-muted">{label(effective(c.id))}</td>
                </tr>
              )
            })}
            {!tree.length && (
              <tr>
                <td colSpan={3} className="k-muted">
                  Chưa có nhóm hàng — mọi hàng tính theo ngành mặc định.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
