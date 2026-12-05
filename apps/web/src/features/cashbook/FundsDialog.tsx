/**
 * Quản lý quỹ (tài khoản ngân hàng / ví) và loại thu chi — quyền cashbook.fund.create|cashbook.fund.update.
 * CR-041: tài khoản có phạm vi "Toàn hệ thống" / chi nhánh và phân quyền từng tài khoản (người được thấy / dùng).
 */
import { useEffect, useState } from 'react'
import type { FundDto, VoucherTypeDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  Checkbox,
  ErrorBanner,
  Modal,
  MultiSelect,
  type MultiOption,
  SelectField,
  Tabs,
  TextField,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

const FUND_TYPE: Record<string, string> = { CASH: 'Tiền mặt', BANK: 'Ngân hàng', WALLET: 'Ví điện tử' }

interface FundForm {
  id: string | null
  type: string
  name: string
  bankName: string
  accountNumber: string
  accountName: string
  note: string
  allBranches: boolean
  branchIds: string[]
  restrictUsers: boolean
  userIds: string[]
}

export function FundsDialog({
  open,
  funds,
  types,
  onClose,
  onChanged,
  startNew,
}: {
  open: boolean
  funds: FundDto[]
  types: VoucherTypeDto[]
  onClose: () => void
  onChanged: () => void
  /** Mở thẳng form thêm tài khoản (nút "Thêm" cạnh ô chọn tài khoản — như KiotViet). */
  startNew?: boolean
}) {
  const s = useSession()
  const toast = useToast()
  const [tab, setTab] = useState<'funds' | 'types'>('funds')
  const [err, setErr] = useState<unknown>(null)
  const blank = (): FundForm => ({
    id: null,
    type: 'BANK',
    name: '',
    bankName: '',
    accountNumber: '',
    accountName: '',
    note: '',
    // CR-041: tài khoản ngân hàng là của công ty → mặc định "Toàn hệ thống".
    allBranches: true,
    branchIds: s.branchId ? [s.branchId] : [],
    restrictUsers: false,
    userIds: [],
  })
  const [f, setF] = useState<FundForm>(blank)
  const [users, setUsers] = useState<MultiOption[]>([])
  const [t, setT] = useState({ name: '', direction: 'OUT', defaultBusinessResult: true })
  useEffect(() => {
    if (!open) return
    setErr(null)
    setTab('funds')
    setF(blank())
    setT({ name: '', direction: 'OUT', defaultBusinessResult: true })
    void api
      .get<{ items: { id: string; displayName: string; username: string }[] }>(
        '/api/v1/cashbook/funds/user-options',
      )
      .then((r) => setUsers(r.items.map((u) => ({ value: u.id, label: `${u.displayName} (${u.username})` }))))
      .catch(() => setUsers([]))
  }, [open])
  if (!open) return null
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setErr(null)
    try {
      await fn()
      toast.success(msg)
      onChanged()
      return true
    } catch (e) {
      setErr(e)
      return false
    }
  }
  const branches = s.me?.branches ?? []
  const edit = (x: FundDto) =>
    setF({
      id: x.id,
      type: x.type,
      name: x.name,
      bankName: x.bankName ?? '',
      accountNumber: x.accountNumber ?? '',
      accountName: x.accountName ?? '',
      note: x.note ?? '',
      allBranches: x.allBranches,
      branchIds: x.branchIds,
      restrictUsers: x.restrictUsers,
      userIds: x.userIds,
    })
  const isCash = f.type === 'CASH'
  const save = async () => {
    const body = {
      name: f.name.trim(),
      bankName: f.bankName.trim() || null,
      accountNumber: f.accountNumber.trim() || null,
      accountName: f.accountName.trim() || null,
      note: f.note.trim() || null,
      ...(isCash
        ? {}
        : {
            allBranches: f.allBranches,
            branchIds: f.branchIds,
            restrictUsers: f.restrictUsers,
            userIds: f.userIds,
          }),
    }
    const ok = await run(
      () =>
        f.id
          ? api.put(`/api/v1/cashbook/funds/${f.id}`, body)
          : api.post('/api/v1/cashbook/funds', { ...body, type: f.type }),
      f.id ? 'Đã lưu tài khoản' : 'Đã thêm tài khoản',
    )
    if (ok) setF(blank())
  }
  const scopeText = (x: FundDto) =>
    x.type === 'CASH'
      ? 'Chi nhánh'
      : x.allBranches
        ? 'Toàn hệ thống'
        : x.branchIds
            .map((id) => branches.find((b) => b.id === id)?.name)
            .filter(Boolean)
            .join(', ') || `${x.branchIds.length} chi nhánh`
  return (
    <Modal open wide title="Quỹ & loại thu chi" onClose={onClose}>
      <ErrorBanner error={err} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'funds', label: 'Quỹ / tài khoản' },
          { key: 'types', label: 'Loại thu chi' },
        ]}
      />
      {tab === 'funds' && (
        <>
          {!startNew && (
            <table className="k-table">
              <thead>
                <tr>
                  <th>Tên</th>
                  <th>Loại</th>
                  <th>Số tài khoản</th>
                  <th>Phạm vi</th>
                  <th>Phân quyền</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {funds.map((x) => (
                  <tr key={x.id}>
                    <td>{x.name}</td>
                    <td>{FUND_TYPE[x.type]}</td>
                    <td>{[x.bankName, x.accountNumber].filter(Boolean).join(' — ')}</td>
                    <td>{scopeText(x)}</td>
                    <td>
                      {x.type === 'CASH'
                        ? 'Theo quyền chi nhánh'
                        : x.restrictUsers
                          ? `${x.userIds.length} người`
                          : 'Mọi người có quyền sổ quỹ'}
                    </td>
                    <td>
                      {x.status === 'ACTIVE' ? <Badge tone="success">Đang dùng</Badge> : <Badge>Ngừng</Badge>}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {x.type !== 'CASH' && (
                        <>
                          <Button size="sm" onClick={() => edit(x)}>
                            Sửa
                          </Button>{' '}
                          <Button
                            size="sm"
                            onClick={() =>
                              void run(
                                () =>
                                  api.put(`/api/v1/cashbook/funds/${x.id}`, {
                                    name: x.name,
                                    status: x.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                                  }),
                                'Đã cập nhật',
                              )
                            }
                          >
                            {x.status === 'ACTIVE' ? 'Ngừng' : 'Dùng lại'}
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h4>{f.id ? `Sửa tài khoản ${f.name}` : 'Thêm tài khoản'}</h4>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
            {!f.id && (
              <SelectField
                label="Loại"
                value={f.type}
                onChange={(v) => setF({ ...f, type: v })}
                options={[
                  { value: 'BANK', label: 'Ngân hàng' },
                  { value: 'WALLET', label: 'Ví điện tử' },
                ]}
              />
            )}
            <TextField label="Tên hiển thị" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
            <TextField
              label="Ngân hàng / ví"
              value={f.bankName}
              onChange={(v) => setF({ ...f, bankName: v })}
            />
            <TextField
              label="Số tài khoản"
              value={f.accountNumber}
              onChange={(v) => setF({ ...f, accountNumber: v })}
            />
            <TextField
              label="Chủ tài khoản"
              value={f.accountName}
              onChange={(v) => setF({ ...f, accountName: v })}
            />
            <TextField label="Ghi chú" value={f.note} onChange={(v) => setF({ ...f, note: v })} />
          </div>
          {!isCash && (
            <>
              <div className="k-field">
                <label>Phạm vi áp dụng</label>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <label>
                    <input
                      type="radio"
                      name="fund-scope"
                      checked={f.allBranches}
                      onChange={() => setF({ ...f, allBranches: true })}
                    />{' '}
                    Toàn hệ thống (tài khoản công ty, mọi chi nhánh)
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="fund-scope"
                      checked={!f.allBranches}
                      onChange={() => setF({ ...f, allBranches: false })}
                    />{' '}
                    Chi nhánh
                  </label>
                </div>
                {!f.allBranches && (
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
                    {branches.map((b) => (
                      <Checkbox
                        key={b.id}
                        label={b.name}
                        checked={f.branchIds.includes(b.id)}
                        onChange={(on) =>
                          setF({
                            ...f,
                            branchIds: on ? [...f.branchIds, b.id] : f.branchIds.filter((x) => x !== b.id),
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
              <div className="k-field">
                <label>Phân quyền tài khoản</label>
                <Checkbox
                  label="Chỉ những người được chọn mới thấy và dùng tài khoản này"
                  checked={f.restrictUsers}
                  onChange={(v) => setF({ ...f, restrictUsers: v })}
                />
                {f.restrictUsers && (
                  <div style={{ marginTop: 6 }}>
                    <MultiSelect
                      label="Người được dùng"
                      allLabel="chưa chọn ai (chỉ chủ cửa hàng)"
                      options={users}
                      value={f.userIds}
                      onChange={(v) => setF({ ...f, userIds: v })}
                      testId="fund-users"
                    />
                    <p className="k-muted">
                      Chủ cửa hàng luôn thấy mọi tài khoản. Người lập tài khoản được tự thêm vào danh sách.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            {f.id && <Button onClick={() => setF(blank())}>Bỏ qua</Button>}
            <Button
              variant="primary"
              disabled={!f.name.trim() || (!isCash && !f.allBranches && !f.branchIds.length)}
              onClick={() => void save()}
            >
              {f.id ? 'Lưu' : 'Thêm'}
            </Button>
          </div>
        </>
      )}
      {tab === 'types' && (
        <>
          <table className="k-table">
            <thead>
              <tr>
                <th>Tên</th>
                <th>Chiều</th>
                <th>Hạch toán KQKD</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {types.map((x) => (
                <tr key={x.id}>
                  <td>
                    {x.name} {x.systemCode && <span className="k-muted">(hệ thống)</span>}
                  </td>
                  <td>{x.direction === 'IN' ? 'Thu' : 'Chi'}</td>
                  <td>{x.defaultBusinessResult ? 'Có' : 'Không'}</td>
                  <td>
                    {!x.systemCode && (
                      <Button
                        size="sm"
                        onClick={() =>
                          void run(
                            () =>
                              api.put(`/api/v1/cashbook/voucher-types/${x.id}`, {
                                status: x.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                              }),
                            'Đã cập nhật',
                          )
                        }
                      >
                        {x.status === 'ACTIVE' ? 'Ngừng' : 'Dùng lại'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>Thêm loại thu chi</h4>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>
            <TextField label="Tên" value={t.name} onChange={(v) => setT({ ...t, name: v })} />
            <SelectField
              label="Chiều"
              value={t.direction}
              onChange={(v) => setT({ ...t, direction: v })}
              options={[
                { value: 'IN', label: 'Thu' },
                { value: 'OUT', label: 'Chi' },
              ]}
            />
            <Checkbox
              label="Hạch toán KQKD"
              checked={t.defaultBusinessResult}
              onChange={(v) => setT({ ...t, defaultBusinessResult: v })}
            />
            <Button
              variant="primary"
              disabled={!t.name.trim()}
              onClick={async () => {
                if (
                  await run(
                    () => api.post('/api/v1/cashbook/voucher-types', { ...t, name: t.name.trim() }),
                    'Đã thêm',
                  )
                )
                  setT({ ...t, name: '' })
              }}
            >
              Thêm
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
