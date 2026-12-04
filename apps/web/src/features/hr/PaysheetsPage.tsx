/**
 * Bảng lương (NV1 — CR-038, học theo KiotViet "Nhân viên → Bảng lương"): tạo bảng cho 1 kỳ làm việc, xem phiếu lương từng
 * nhân viên (lương chính, làm thêm, thưởng, hoa hồng, phụ cấp, giảm trừ), sửa thưởng / giảm trừ khác, tải lại, chốt lương,
 * thanh toán (phiếu chi sổ quỹ), hủy.
 */
import { useEffect, useState } from 'react'
import type { FundDto, PaysheetDetailDto, PaysheetDto, PayslipDto } from '@kiot/api-client'
import {
  MultiSelect,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Field,
  Modal,
  MoneyInput,
  PageHeader,
  SelectField,
  TextField,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { SHEET_STATUS, dmy, minutesText, ymd } from './shared'
import './hr.css'

const SheetBadge = ({ status }: { status: string }) => {
  const s = SHEET_STATUS[status]
  return s ? <Badge tone={s.tone}>{s.label}</Badge> : <>{status}</>
}

function monthRange(offset = 0) {
  const d = new Date()
  const first = new Date(d.getFullYear(), d.getMonth() + offset, 1)
  const last = new Date(d.getFullYear(), d.getMonth() + offset + 1, 0)
  return { from: ymd(first), to: ymd(last) }
}

function CreateDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const r = monthRange()
    setFrom(r.from)
    setTo(r.to)
    setName('')
    setErr(null)
  }, [open])
  if (!open) return null
  return (
    <Modal
      open
      title="Thêm bảng lương"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={busy || !from || !to}
            onClick={async () => {
              setErr(null)
              setBusy(true)
              try {
                const r = await api.post<PaysheetDetailDto>('/api/v1/hr/paysheets', {
                  name: name.trim() || null,
                  periodStart: from,
                  periodEnd: to,
                })
                onCreated(r.id)
              } catch (e) {
                setErr(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            Tạo bảng lương
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="hr-row">
        {[
          ['Tháng này', 0],
          ['Tháng trước', -1],
        ].map(([l, o]) => (
          <Button
            key={l as string}
            size="sm"
            onClick={() => {
              const r = monthRange(o as number)
              setFrom(r.from)
              setTo(r.to)
            }}
          >
            {l}
          </Button>
        ))}
      </div>
      <div className="hr-grid3" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Field label="Kỳ làm việc từ">
          <input
            type="date"
            className="k-input"
            aria-label="Từ ngày"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="đến">
          <input
            type="date"
            className="k-input"
            aria-label="Đến ngày"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
      </div>
      <TextField label="Tên bảng lương" placeholder="Tự đặt theo kỳ" value={name} onChange={setName} />
      <p className="k-muted">
        Gồm nhân viên đang làm có chi nhánh trả lương là chi nhánh này. Lương tính từ thiết lập lương, bảng
        chấm công và doanh thu bán hàng trong kỳ.
      </p>
    </Modal>
  )
}

function SlipDialog({
  slip,
  editable,
  onClose,
  onSaved,
}: {
  slip: PayslipDto | null
  editable: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [xb, setXb] = useState('')
  const [xd, setXd] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    setXb(slip?.extraBonus === '0' ? '' : (slip?.extraBonus ?? ''))
    setXd(slip?.extraDeduction === '0' ? '' : (slip?.extraDeduction ?? ''))
    setNote(slip?.note ?? '')
    setErr(null)
  }, [slip])
  if (!slip) return null
  const rows: [string, string, string?][] = [
    [
      'Lương chính',
      slip.baseSalary,
      `${slip.workShifts} ca · ${slip.workDays} ngày công · ${minutesText(slip.workMinutes)}`,
    ],
    ['Làm thêm giờ', slip.overtimePay, slip.overtimeMinutes ? minutesText(slip.overtimeMinutes) : undefined],
    ['Thưởng', slip.bonus, `Doanh thu ${formatMoney(slip.revenue)}`],
    ['Hoa hồng', slip.commission],
    ['Phụ cấp', slip.allowance],
    [
      'Giảm trừ',
      `-${slip.deduction}`,
      slip.lateCount || slip.earlyCount
        ? `${slip.lateCount} lần muộn · ${slip.earlyCount} lần sớm`
        : undefined,
    ],
  ]
  return (
    <Modal
      open
      title={`Phiếu lương ${slip.code} — ${slip.employeeName}`}
      onClose={onClose}
      footer={
        editable ? (
          <>
            <Button onClick={onClose}>Bỏ qua</Button>
            <Button
              variant="primary"
              onClick={async () => {
                setErr(null)
                try {
                  await api.put(`/api/v1/hr/payslips/${slip.id}`, {
                    extraBonus: xb || '0',
                    extraDeduction: xd || '0',
                    note: note.trim() || null,
                  })
                  onSaved()
                } catch (e) {
                  setErr(e)
                }
              }}
            >
              Lưu
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Đóng</Button>
        )
      }
    >
      <ErrorBanner error={err} />
      <table className="k-table">
        <tbody>
          {rows.map(([k, v, hint]) => (
            <tr key={k}>
              <td>
                {k}
                {hint && <div className="k-muted">{hint}</div>}
              </td>
              <td style={{ textAlign: 'right' }}>{formatMoney(v)}</td>
            </tr>
          ))}
          {!editable && (
            <>
              <tr>
                <td>Thưởng khác</td>
                <td style={{ textAlign: 'right' }}>{formatMoney(slip.extraBonus)}</td>
              </tr>
              <tr>
                <td>Giảm trừ khác</td>
                <td style={{ textAlign: 'right' }}>{formatMoney(`-${slip.extraDeduction}`)}</td>
              </tr>
            </>
          )}
          <tr>
            <td>
              <b>Tổng lương</b>
            </td>
            <td style={{ textAlign: 'right' }}>
              <b>{formatMoney(slip.total)}</b>
            </td>
          </tr>
          <tr>
            <td>Đã trả</td>
            <td style={{ textAlign: 'right' }}>{formatMoney(slip.paid)}</td>
          </tr>
          <tr>
            <td>Còn cần trả</td>
            <td style={{ textAlign: 'right' }}>{formatMoney(slip.remaining)}</td>
          </tr>
        </tbody>
      </table>
      {editable && (
        <div className="hr-grid3" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 12 }}>
          <Field label="Thưởng khác">
            <MoneyInput aria-label="Thưởng khác" value={xb} onChange={setXb} />
          </Field>
          <Field label="Giảm trừ khác">
            <MoneyInput aria-label="Giảm trừ khác" value={xd} onChange={setXd} />
          </Field>
          <div className="hr-span3">
            <TextField label="Ghi chú" value={note} onChange={setNote} />
          </div>
        </div>
      )}
      {!editable && slip.note && <p className="k-muted">Ghi chú: {slip.note}</p>}
    </Modal>
  )
}

function PayDialog({
  sheet,
  onClose,
  onPaid,
}: {
  sheet: PaysheetDetailDto | null
  onClose: () => void
  onPaid: (n: number) => void
}) {
  const [funds, setFunds] = useState<FundDto[]>([])
  const [fund, setFund] = useState('')
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  useEffect(() => {
    if (!sheet) return
    setErr(null)
    setNote('')
    setKey(crypto.randomUUID())
    setAmounts(
      Object.fromEntries(sheet.payslips.filter((p) => p.remaining !== '0').map((p) => [p.id, p.remaining])),
    )
    void api.get<{ items: FundDto[] }>('/api/v1/cashbook/funds').then((r) => {
      setFunds(r.items)
      setFund((f) => f || r.items.find((x) => x.type === 'CASH')?.id || r.items[0]?.id || '')
    })
  }, [sheet])
  if (!sheet) return null
  const due = sheet.payslips.filter((p) => p.remaining !== '0')
  return (
    <Modal
      open
      wide
      title={`Thanh toán lương ${sheet.code}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={busy || !fund}
            onClick={async () => {
              setErr(null)
              setBusy(true)
              try {
                const items = Object.entries(amounts)
                  .filter(([, v]) => v && v !== '0')
                  .map(([payslipId, amount]) => ({ payslipId, amount }))
                // Cùng khóa khi bấm lại (lỗi mạng) → máy chủ trả phiếu chi cũ, không chi 2 lần.
                const r = await api.command<{ items: unknown[] }>(
                  `/api/v1/hr/paysheets/${sheet.id}/pay`,
                  { fundId: fund, note: note.trim() || null, items },
                  key,
                )
                onPaid(r.items.length)
              } catch (e) {
                setErr(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            Tạo phiếu chi
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="hr-grid3" style={{ gridTemplateColumns: '1fr 2fr' }}>
        <SelectField
          label="Chi từ quỹ"
          value={fund}
          onChange={setFund}
          options={funds.map((f) => ({ value: f.id, label: f.name }))}
        />
        <TextField
          label="Ghi chú phiếu chi"
          placeholder="Tự ghi: Trả lương …"
          value={note}
          onChange={setNote}
        />
      </div>
      <table className="k-table" style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th>Nhân viên</th>
            <th style={{ textAlign: 'right' }}>Còn cần trả</th>
            <th style={{ textAlign: 'right' }}>Trả lần này</th>
          </tr>
        </thead>
        <tbody>
          {due.map((p) => (
            <tr key={p.id}>
              <td>
                {p.employeeName} <span className="k-muted">{p.employeeCode}</span>
              </td>
              <td style={{ textAlign: 'right' }}>{formatMoney(p.remaining)}</td>
              <td style={{ textAlign: 'right' }}>
                <MoneyInput
                  aria-label={`Trả ${p.employeeName}`}
                  value={amounts[p.id] ?? ''}
                  onChange={(v) => setAmounts({ ...amounts, [p.id]: v })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="k-muted">
        Mỗi nhân viên 1 phiếu chi "Chi trả lương nhân viên" trong Sổ quỹ. Hủy phiếu chi ở Sổ quỹ nếu chi nhầm.
      </p>
    </Modal>
  )
}

function SheetDetail({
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
  const [d, setD] = useState<PaysheetDetailDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [slip, setSlip] = useState<PayslipDto | null>(null)
  const [pay, setPay] = useState(false)
  const [confirm, setConfirm] = useState<'lock' | 'cancel' | null>(null)
  const load = () =>
    id
      ? api
          .get<PaysheetDetailDto>(`/api/v1/hr/paysheets/${id}`)
          .then((r) => {
            setD(r)
            setErr(null)
          })
          .catch(setErr)
      : Promise.resolve()
  useEffect(() => {
    setD(null)
    void load()
  }, [id])
  if (!id) return null
  const manage = s.can('hr.paysheet.manage')
  const act = async (path: string, ok: string) => {
    try {
      await api.post(`/api/v1/hr/paysheets/${id}/${path}`, {})
      toast.success(ok)
      await load()
      onChanged()
    } catch (e) {
      toast.error(e)
    }
  }
  return (
    <Modal
      open
      wide
      title={d ? `${d.code} · ${d.name}` : 'Bảng lương'}
      onClose={onClose}
      footer={
        d && (
          <>
            {manage && d.status !== 'CANCELLED' && (
              <Button variant="danger" onClick={() => setConfirm('cancel')}>
                Hủy bảng
              </Button>
            )}
            {manage && d.status === 'DRAFT' && (
              <Button onClick={() => void act('recalc', 'Đã tải lại dữ liệu chấm công, doanh thu')}>
                Tải lại
              </Button>
            )}
            {manage && d.status === 'DRAFT' && (
              <Button variant="primary" onClick={() => setConfirm('lock')}>
                Chốt lương
              </Button>
            )}
            {d.status === 'LOCKED' && s.can('hr.paysheet.pay') && d.remaining !== '0' && (
              <Button variant="primary" onClick={() => setPay(true)}>
                Thanh toán
              </Button>
            )}
          </>
        )
      }
    >
      <ErrorBanner error={err} />
      {d && (
        <>
          <p className="k-muted">
            <SheetBadge status={d.status} /> Kỳ làm việc {dmy(d.periodStart)} – {dmy(d.periodEnd)} ·{' '}
            {d.employeeCount} nhân viên
          </p>
          <div className="hr-cards">
            <div className="hr-card">
              <span>Tổng lương</span>
              <b>{formatMoney(d.total)}</b>
            </div>
            <div className="hr-card">
              <span>Đã trả</span>
              <b>{formatMoney(d.paid)}</b>
            </div>
            <div className="hr-card">
              <span>Còn cần trả</span>
              <b>{formatMoney(d.remaining)}</b>
            </div>
            <div className="hr-card">
              <span>Tính lúc</span>
              <b style={{ fontSize: 15 }}>{new Date(d.calculatedAt).toLocaleString('vi-VN')}</b>
            </div>
          </div>
          <DataTable
            id="hr-payslips"
            rows={d.payslips}
            rowKey={(p) => p.id}
            onRowClick={setSlip}
            exportName={`bang-luong-${d.code}`}
            sums={{
              baseSalary: formatMoney(d.payslips.reduce((t, p) => t + BigInt(p.baseSalary), 0n).toString()),
              total: formatMoney(d.total),
              paid: formatMoney(d.paid),
              remaining: formatMoney(d.remaining),
            }}
            columns={[
              { key: 'code', title: 'Mã phiếu', width: 100 },
              { key: 'employeeName', title: 'Nhân viên' },
              { key: 'workDays', title: 'Ngày công', align: 'right', width: 90 },
              {
                key: 'baseSalary',
                title: 'Lương chính',
                align: 'right',
                render: (p) => formatMoney(p.baseSalary),
              },
              {
                key: 'overtimePay',
                title: 'Làm thêm',
                align: 'right',
                render: (p) => formatMoney(p.overtimePay),
              },
              {
                key: 'bonus',
                title: 'Thưởng',
                align: 'right',
                render: (p) => formatMoney((BigInt(p.bonus) + BigInt(p.extraBonus)).toString()),
              },
              {
                key: 'commission',
                title: 'Hoa hồng',
                align: 'right',
                render: (p) => formatMoney(p.commission),
              },
              { key: 'allowance', title: 'Phụ cấp', align: 'right', render: (p) => formatMoney(p.allowance) },
              {
                key: 'deduction',
                title: 'Giảm trừ',
                align: 'right',
                render: (p) => formatMoney((BigInt(p.deduction) + BigInt(p.extraDeduction)).toString()),
              },
              {
                key: 'total',
                title: 'Tổng lương',
                align: 'right',
                render: (p) => <b>{formatMoney(p.total)}</b>,
              },
              { key: 'paid', title: 'Đã trả', align: 'right', render: (p) => formatMoney(p.paid) },
              {
                key: 'remaining',
                title: 'Còn cần trả',
                align: 'right',
                render: (p) => formatMoney(p.remaining),
              },
            ]}
          />
        </>
      )}
      <SlipDialog
        slip={slip}
        editable={!!d && d.status === 'DRAFT' && manage}
        onClose={() => setSlip(null)}
        onSaved={() => {
          setSlip(null)
          void load()
          onChanged()
        }}
      />
      <PayDialog
        sheet={pay ? d : null}
        onClose={() => setPay(false)}
        onPaid={(n) => {
          setPay(false)
          toast.success(`Đã tạo ${n} phiếu chi lương`)
          void load()
          onChanged()
        }}
      />
      <ConfirmDialog
        open={!!confirm}
        danger={confirm === 'cancel'}
        title={confirm === 'lock' ? 'Chốt lương' : 'Hủy bảng lương'}
        message={
          confirm === 'lock'
            ? 'Sau khi chốt không tải lại / sửa được, chấm công trong kỳ bị khóa. Chốt để thanh toán lương.'
            : 'Bảng đã trả lương thì phải hủy các phiếu chi lương ở Sổ quỹ trước.'
        }
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm
          setConfirm(null)
          await act(c === 'lock' ? 'lock' : 'cancel', c === 'lock' ? 'Đã chốt lương' : 'Đã hủy bảng lương')
        }}
      />
    </Modal>
  )
}

export function PaysheetsPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<PaysheetDto[]>([])
  // Như KiotViet: trạng thái đánh dấu nhiều, mặc định ẩn bảng đã hủy; lọc theo kỳ làm việc.
  const [status, setStatus] = useState<string[]>(['DRAFT', 'LOCKED'])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [create, setCreate] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const load = () =>
    api
      .get<{ items: PaysheetDto[] }>('/api/v1/hr/paysheets', {
        ...(status.length ? { status: status.join(',') } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      })
      .then((r) => {
        setRows(r.items)
        setErr(null)
      })
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId, status.join(','), from, to])
  return (
    <div className="k-page">
      <PageHeader
        title="Bảng lương"
        actions={
          s.can('hr.paysheet.manage') && (
            <Button variant="primary" onClick={() => setCreate(true)}>
              + Bảng lương
            </Button>
          )
        }
      />
      <ErrorBanner error={err} />
      <DataTable
        id="hr-paysheets"
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => setOpen(r.id)}
        exportName="bang-luong"
        toolbar={
          <div className="hr-toolbar">
            <MultiSelect
              label="Trạng thái"
              options={[
                { value: 'DRAFT', label: 'Tạm tính' },
                { value: 'LOCKED', label: 'Đã chốt lương' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
              value={status}
              onChange={setStatus}
            />
            <span className="k-muted">Kỳ làm việc</span>
            <input
              className="k-input"
              type="date"
              aria-label="Kỳ làm việc từ ngày"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
            <span className="k-muted">→</span>
            <input
              className="k-input"
              type="date"
              aria-label="Kỳ làm việc đến ngày"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        }
        empty="Chưa có bảng lương."
        columns={[
          { key: 'code', title: 'Mã', width: 110 },
          { key: 'name', title: 'Tên bảng lương' },
          {
            key: 'period',
            title: 'Kỳ làm việc',
            width: 200,
            render: (r) => `${dmy(r.periodStart)} – ${dmy(r.periodEnd)}`,
          },
          { key: 'employeeCount', title: 'Nhân viên', align: 'right', width: 100 },
          { key: 'total', title: 'Tổng lương', align: 'right', render: (r) => formatMoney(r.total) },
          { key: 'paid', title: 'Đã trả', align: 'right', render: (r) => formatMoney(r.paid) },
          { key: 'remaining', title: 'Còn cần trả', align: 'right', render: (r) => formatMoney(r.remaining) },
          { key: 'status', title: 'Trạng thái', width: 150, render: (r) => <SheetBadge status={r.status} /> },
        ]}
      />
      <CreateDialog
        open={create}
        onClose={() => setCreate(false)}
        onCreated={(id) => {
          setCreate(false)
          toast.success('Đã tạo bảng lương tạm tính')
          void load()
          setOpen(id)
        }}
      />
      <SheetDetail id={open} onClose={() => setOpen(null)} onChanged={() => void load()} />
    </div>
  )
}
