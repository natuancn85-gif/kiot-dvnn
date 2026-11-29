/** Quản lý quỹ (tài khoản ngân hàng / ví) và loại thu chi — quyền cashbook.fund.manage. */
import { useEffect, useState } from 'react'
import type { FundDto, VoucherTypeDto } from '@kiot/api-client'
import { Badge, Button, Checkbox, ErrorBanner, Modal, SelectField, Tabs, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

const FUND_TYPE: Record<string, string> = { CASH: 'Tiền mặt', BANK: 'Ngân hàng', WALLET: 'Ví điện tử' }

export function FundsDialog({
  open,
  funds,
  types,
  onClose,
  onChanged,
}: {
  open: boolean
  funds: FundDto[]
  types: VoucherTypeDto[]
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [tab, setTab] = useState<'funds' | 'types'>('funds')
  const [err, setErr] = useState<unknown>(null)
  const [f, setF] = useState({
    type: 'BANK',
    name: '',
    bankName: '',
    accountNumber: '',
    accountName: '',
    branchIds: [] as string[],
  })
  const [t, setT] = useState({ name: '', direction: 'OUT', defaultBusinessResult: true })
  useEffect(() => {
    if (!open) return
    setErr(null)
    setF({
      type: 'BANK',
      name: '',
      bankName: '',
      accountNumber: '',
      accountName: '',
      branchIds: s.branchId ? [s.branchId] : [],
    })
    setT({ name: '', direction: 'OUT', defaultBusinessResult: true })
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
          <table className="k-table">
            <thead>
              <tr>
                <th>Tên</th>
                <th>Loại</th>
                <th>Số tài khoản</th>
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
                  <td>
                    {x.status === 'ACTIVE' ? <Badge tone="success">Đang dùng</Badge> : <Badge>Ngừng</Badge>}
                  </td>
                  <td>
                    {x.type !== 'CASH' && (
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
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>Thêm tài khoản</h4>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
            <SelectField
              label="Loại"
              value={f.type}
              onChange={(v) => setF({ ...f, type: v })}
              options={[
                { value: 'BANK', label: 'Ngân hàng' },
                { value: 'WALLET', label: 'Ví điện tử' },
              ]}
            />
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
          </div>
          <div className="k-field">
            <label>Dùng ở chi nhánh</label>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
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
          </div>
          <Button
            variant="primary"
            disabled={!f.name.trim() || !f.branchIds.length}
            onClick={async () => {
              const ok = await run(
                () =>
                  api.post('/api/v1/cashbook/funds', {
                    type: f.type,
                    name: f.name.trim(),
                    bankName: f.bankName.trim() || null,
                    accountNumber: f.accountNumber.trim() || null,
                    accountName: f.accountName.trim() || null,
                    branchIds: f.branchIds,
                  }),
                'Đã thêm tài khoản',
              )
              if (ok) setF({ ...f, name: '', bankName: '', accountNumber: '', accountName: '' })
            }}
          >
            Thêm
          </Button>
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
