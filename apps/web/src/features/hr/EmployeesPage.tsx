/**
 * Danh sách nhân viên (NV1 — CR-038, học theo KiotViet "Nhân viên"): tìm, lọc trạng thái, thêm / sửa hồ sơ + thiết lập lương
 * (lương chính, làm thêm, thưởng theo doanh thu, hoa hồng, phụ cấp, giảm trừ), xem phiếu lương và nợ lương.
 */
import { useEffect, useState } from 'react'
import type {
  AllowanceDto,
  BonusTierDto,
  CommissionTableDto,
  DeductionDto,
  EmployeeDto,
  PayslipDto,
  SalaryBasisDto,
} from '@kiot/api-client'
import {
  DateInput,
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
  PercentInput,
  SelectField,
  StatusBadge,
  Tabs,
  TextField,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useBranchUsers } from '../../lib/use-branch-users'
import { useSession } from '../../lib/session'
import { BASIS_LABEL, BASIS_UNIT, SHEET_STATUS, dmy } from './shared'
import './hr.css'

const X = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <Button size="sm" aria-label={label} onClick={onClick}>
    ✕
  </Button>
)

function SalaryEditor({
  value,
  onChange,
  tables,
}: {
  value: EmployeeDto['salary']
  onChange: (v: EmployeeDto['salary']) => void
  tables: CommissionTableDto[]
}) {
  const set = (p: Partial<EmployeeDto['salary']>) => onChange({ ...value, ...p })
  const tiers = value.bonusTiers
  const allow = value.allowances
  const ded = value.deductions
  return (
    <div className="hr-salary">
      <section className="hr-block">
        <h4>Lương chính</h4>
        <div className="hr-grid3">
          <SelectField
            label="Loại lương"
            value={value.basis ?? ''}
            onChange={(v) => set({ basis: (v || null) as SalaryBasisDto | null })}
            options={[
              { value: '', label: 'Không có lương chính' },
              ...(Object.keys(BASIS_LABEL) as SalaryBasisDto[]).map((k) => ({
                value: k,
                label: BASIS_LABEL[k],
              })),
            ]}
          />
          {value.basis && (
            <Field label={`Mức lương ${BASIS_UNIT[value.basis]}`}>
              <MoneyInput
                aria-label="Mức lương"
                value={value.baseRate}
                onChange={(v) => set({ baseRate: v })}
              />
            </Field>
          )}
          {value.basis === 'STANDARD_DAY' && (
            <TextField
              label="Ngày công chuẩn / tháng"
              value={String(value.standardDays)}
              onChange={(v) => set({ standardDays: Number.parseInt(v, 10) || 0 })}
            />
          )}
        </div>
        <p className="k-muted">
          {value.basis === 'SHIFT' && 'Mỗi ca đi làm hoặc nghỉ có phép được tính 1 ca lương.'}
          {value.basis === 'HOUR' && 'Tính theo số giờ làm thực tế trên bảng chấm công.'}
          {value.basis === 'STANDARD_DAY' && 'Lương tháng × số ngày công / ngày công chuẩn.'}
          {value.basis === 'FIXED' && 'Nhận đủ mức lương mỗi kỳ, không phụ thuộc chấm công.'}
        </p>
      </section>

      <section className="hr-block">
        <h4>Làm thêm giờ</h4>
        <div className="hr-grid3">
          <Field label="Tiền 1 giờ làm thêm (0 = không tính)">
            <MoneyInput
              aria-label="Tiền 1 giờ làm thêm"
              value={value.overtimePerHour}
              onChange={(v) => set({ overtimePerHour: v })}
            />
          </Field>
        </div>
      </section>

      <section className="hr-block">
        <h4>Thưởng theo doanh thu cá nhân</h4>
        {tiers.map((t, i) => (
          <div key={i} className="hr-row">
            <span>Doanh thu từ</span>
            <MoneyInput
              aria-label={`Mốc doanh thu ${i + 1}`}
              value={t.fromRevenue}
              onChange={(v) =>
                set({ bonusTiers: tiers.map((x, j) => (j === i ? { ...x, fromRevenue: v } : x)) })
              }
            />
            <span>thưởng</span>
            {t.kind === 'PERCENT' ? (
              <PercentInput
                aria-label={`% thưởng ${i + 1}`}
                value={t.value}
                onChange={(v) => set({ bonusTiers: tiers.map((x, j) => (j === i ? { ...x, value: v } : x)) })}
              />
            ) : (
              <MoneyInput
                aria-label={`Tiền thưởng ${i + 1}`}
                value={t.value}
                onChange={(v) => set({ bonusTiers: tiers.map((x, j) => (j === i ? { ...x, value: v } : x)) })}
              />
            )}
            <select
              className="k-select"
              aria-label={`Loại thưởng ${i + 1}`}
              value={t.kind}
              onChange={(e) =>
                set({
                  bonusTiers: tiers.map((x, j) =>
                    j === i ? { ...x, kind: e.target.value as BonusTierDto['kind'], value: '' } : x,
                  ),
                })
              }
            >
              <option value="AMOUNT">VNĐ</option>
              <option value="PERCENT">% doanh thu</option>
            </select>
            <X
              label={`Bỏ mốc ${i + 1}`}
              onClick={() => set({ bonusTiers: tiers.filter((_, j) => j !== i) })}
            />
          </div>
        ))}
        <Button
          size="sm"
          onClick={() => set({ bonusTiers: [...tiers, { fromRevenue: '', kind: 'AMOUNT', value: '' }] })}
        >
          + Mốc thưởng
        </Button>
        <p className="k-muted">
          Lấy mốc cao nhất đạt được. Doanh thu = hóa đơn người này bán trong kỳ trừ hàng trả.
        </p>
      </section>

      <section className="hr-block">
        <h4>Hoa hồng</h4>
        <div className="hr-grid3">
          <SelectField
            label="Bảng hoa hồng"
            value={value.commissionTableId ?? ''}
            onChange={(v) => set({ commissionTableId: v || null })}
            options={[
              { value: '', label: 'Không tính hoa hồng' },
              ...tables.map((t) => ({
                value: t.id,
                label: t.name + (t.status === 'ACTIVE' ? '' : ' (ngừng)'),
              })),
            ]}
          />
        </div>
      </section>

      <section className="hr-block">
        <h4>Phụ cấp</h4>
        {allow.map((a, i) => (
          <div key={i} className="hr-row">
            <input
              className="k-input"
              aria-label={`Tên phụ cấp ${i + 1}`}
              placeholder="Tên phụ cấp"
              value={a.name}
              onChange={(e) =>
                set({ allowances: allow.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })
              }
            />
            <MoneyInput
              aria-label={`Tiền phụ cấp ${i + 1}`}
              value={a.amount}
              onChange={(v) => set({ allowances: allow.map((x, j) => (j === i ? { ...x, amount: v } : x)) })}
            />
            <select
              className="k-select"
              aria-label={`Cách tính phụ cấp ${i + 1}`}
              value={a.kind}
              onChange={(e) =>
                set({
                  allowances: allow.map((x, j) =>
                    j === i ? { ...x, kind: e.target.value as AllowanceDto['kind'] } : x,
                  ),
                })
              }
            >
              <option value="PER_DAY">/ ngày công</option>
              <option value="MONTHLY">/ kỳ lương</option>
            </select>
            <X
              label={`Bỏ phụ cấp ${i + 1}`}
              onClick={() => set({ allowances: allow.filter((_, j) => j !== i) })}
            />
          </div>
        ))}
        <Button
          size="sm"
          onClick={() => set({ allowances: [...allow, { name: '', kind: 'PER_DAY', amount: '' }] })}
        >
          + Phụ cấp
        </Button>
      </section>

      <section className="hr-block">
        <h4>Giảm trừ</h4>
        {ded.map((d, i) => (
          <div key={i} className="hr-row">
            <input
              className="k-input"
              aria-label={`Tên giảm trừ ${i + 1}`}
              placeholder="Tên giảm trừ"
              value={d.name}
              onChange={(e) =>
                set({ deductions: ded.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })
              }
            />
            <MoneyInput
              aria-label={`Tiền giảm trừ ${i + 1}`}
              value={d.amount}
              onChange={(v) => set({ deductions: ded.map((x, j) => (j === i ? { ...x, amount: v } : x)) })}
            />
            <select
              className="k-select"
              aria-label={`Cách tính giảm trừ ${i + 1}`}
              value={d.kind}
              onChange={(e) =>
                set({
                  deductions: ded.map((x, j) =>
                    j === i ? { ...x, kind: e.target.value as DeductionDto['kind'] } : x,
                  ),
                })
              }
            >
              <option value="LATE">/ lần đi muộn</option>
              <option value="EARLY">/ lần về sớm</option>
              <option value="FIXED">/ kỳ lương</option>
            </select>
            <X
              label={`Bỏ giảm trừ ${i + 1}`}
              onClick={() => set({ deductions: ded.filter((_, j) => j !== i) })}
            />
          </div>
        ))}
        <Button
          size="sm"
          onClick={() => set({ deductions: [...ded, { name: '', kind: 'LATE', amount: '' }] })}
        >
          + Giảm trừ
        </Button>
      </section>
    </div>
  )
}

const EMPTY_SALARY: EmployeeDto['salary'] = {
  basis: null,
  baseRate: '',
  standardDays: 26,
  overtimePerHour: '',
  bonusTiers: [],
  allowances: [],
  deductions: [],
  commissionTableId: null,
  commissionTableName: null,
}

function EmployeeForm({
  open,
  emp,
  onClose,
  onSaved,
}: {
  open: boolean
  emp: EmployeeDto | null
  onClose: () => void
  onSaved: (e: EmployeeDto) => void
}) {
  const s = useSession()
  const users = useBranchUsers()
  const [tab, setTab] = useState<'info' | 'salary'>('info')
  const [f, setF] = useState<Record<string, string>>({})
  const [branchIds, setBranchIds] = useState<string[]>([])
  const [salary, setSalary] = useState(EMPTY_SALARY)
  const [tables, setTables] = useState<CommissionTableDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setTab('info')
    setF({
      code: emp?.code ?? '',
      attendanceCode: emp?.attendanceCode ?? '',
      name: emp?.name ?? '',
      phone: emp?.phone ?? '',
      idNumber: emp?.idNumber ?? '',
      birthDate: emp?.birthDate ?? '',
      gender: emp?.gender ?? '',
      email: emp?.email ?? '',
      address: emp?.address ?? '',
      department: emp?.department ?? '',
      jobTitle: emp?.jobTitle ?? '',
      startDate: emp?.startDate ?? '',
      userId: emp?.userId ?? '',
      payBranchId: emp?.payBranchId ?? s.branchId ?? '',
      status: emp?.status ?? 'ACTIVE',
      note: emp?.note ?? '',
    })
    setBranchIds(emp?.branchIds ?? (s.branchId ? [s.branchId] : []))
    setSalary(emp?.salary ?? EMPTY_SALARY)
    if (s.can('hr.commission.view'))
      void api
        .get<{ items: CommissionTableDto[] }>('/api/v1/hr/commission-tables')
        .then((r) => setTables(r.items))
        .catch(() => setTables([]))
  }, [open, emp])
  if (!open) return null
  const branches = s.me?.branches ?? []
  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }))
  const nul = (v: string | undefined) => (v?.trim() ? v.trim() : null)
  const save = async () => {
    setErr(null)
    setBusy(true)
    const body = {
      code: nul(f.code),
      attendanceCode: nul(f.attendanceCode),
      name: f.name!.trim(),
      phone: nul(f.phone),
      idNumber: nul(f.idNumber),
      birthDate: nul(f.birthDate),
      gender: (nul(f.gender) as 'MALE' | 'FEMALE' | null) ?? null,
      email: nul(f.email),
      address: nul(f.address),
      department: nul(f.department),
      jobTitle: nul(f.jobTitle),
      startDate: nul(f.startDate),
      userId: nul(f.userId),
      payBranchId: nul(f.payBranchId),
      branchIds,
      status: f.status as 'ACTIVE' | 'INACTIVE',
      note: nul(f.note),
      salary: {
        basis: salary.basis,
        baseRate: salary.baseRate || '0',
        standardDays: salary.standardDays,
        overtimePerHour: salary.overtimePerHour || '0',
        bonusTiers: salary.bonusTiers.map((t) => ({
          ...t,
          fromRevenue: t.fromRevenue || '0',
          value: t.value || '0',
        })),
        allowances: salary.allowances.map((a) => ({ ...a, amount: a.amount || '0' })),
        deductions: salary.deductions.map((d) => ({ ...d, amount: d.amount || '0' })),
        commissionTableId: salary.commissionTableId,
      },
    }
    try {
      const r = emp
        ? await api.put<EmployeeDto>(`/api/v1/hr/employees/${emp.id}`, body)
        : await api.post<EmployeeDto>('/api/v1/hr/employees', body)
      onSaved(r)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      wide
      title={emp ? `Sửa nhân viên ${emp.code}` : 'Thêm nhân viên'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button variant="primary" disabled={!f.name?.trim() || busy} onClick={() => void save()}>
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'info', label: 'Thông tin' },
          ...(s.can('hr.employee.salary_edit') ? [{ key: 'salary' as const, label: 'Thiết lập lương' }] : []),
        ]}
      />
      {tab === 'info' ? (
        <div className="hr-grid3">
          <TextField label="Mã nhân viên" placeholder="Tự động" value={f.code ?? ''} onChange={set('code')} />
          <TextField label="Tên nhân viên *" value={f.name ?? ''} onChange={set('name')} />
          <TextField label="Mã chấm công" value={f.attendanceCode ?? ''} onChange={set('attendanceCode')} />
          <TextField label="Điện thoại" value={f.phone ?? ''} onChange={set('phone')} />
          <TextField label="Số CMND / CCCD" value={f.idNumber ?? ''} onChange={set('idNumber')} />
          <Field label="Ngày sinh">
            <DateInput
              aria-label="Ngày sinh"
              value={f.birthDate ?? ''}
              onChange={(v) => set('birthDate')(v)}
            />
          </Field>
          <SelectField
            label="Giới tính"
            value={f.gender ?? ''}
            onChange={set('gender')}
            options={[
              { value: '', label: '—' },
              { value: 'MALE', label: 'Nam' },
              { value: 'FEMALE', label: 'Nữ' },
            ]}
          />
          <TextField label="Email" value={f.email ?? ''} onChange={set('email')} />
          <TextField label="Địa chỉ" value={f.address ?? ''} onChange={set('address')} />
          <TextField label="Phòng ban" value={f.department ?? ''} onChange={set('department')} />
          <TextField label="Chức danh" value={f.jobTitle ?? ''} onChange={set('jobTitle')} />
          <Field label="Ngày bắt đầu làm việc">
            <DateInput
              aria-label="Ngày bắt đầu làm việc"
              value={f.startDate ?? ''}
              onChange={(v) => set('startDate')(v)}
            />
          </Field>
          <SelectField
            label="Chi nhánh trả lương"
            value={f.payBranchId ?? ''}
            onChange={(v) => {
              set('payBranchId')(v)
              if (v && !branchIds.includes(v)) setBranchIds([...branchIds, v])
            }}
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
          />
          <SelectField
            label="Tài khoản đăng nhập"
            value={f.userId ?? ''}
            onChange={set('userId')}
            options={[
              { value: '', label: 'Không liên kết' },
              ...users.map((u) => ({ value: u.id, label: u.displayName })),
              ...(emp?.userId && !users.some((u) => u.id === emp.userId)
                ? [{ value: emp.userId, label: emp.userName ?? 'Tài khoản hiện tại' }]
                : []),
            ]}
          />
          <SelectField
            label="Trạng thái"
            value={f.status ?? 'ACTIVE'}
            onChange={set('status')}
            options={[
              { value: 'ACTIVE', label: 'Đang làm việc' },
              { value: 'INACTIVE', label: 'Đã nghỉ' },
            ]}
          />
          <div className="hr-span3">
            <Field label="Chi nhánh làm việc">
              <div className="hr-chips">
                {branches.map((b) => (
                  <label key={b.id} className={'hr-chip' + (branchIds.includes(b.id) ? ' is-on' : '')}>
                    <input
                      type="checkbox"
                      checked={branchIds.includes(b.id)}
                      disabled={b.id === f.payBranchId}
                      onChange={(e) =>
                        setBranchIds(
                          e.target.checked ? [...branchIds, b.id] : branchIds.filter((x) => x !== b.id),
                        )
                      }
                    />
                    {b.name}
                  </label>
                ))}
              </div>
            </Field>
            <TextField label="Ghi chú" value={f.note ?? ''} onChange={set('note')} />
            <p className="k-muted">
              Liên kết tài khoản đăng nhập để tính doanh thu, thưởng và hoa hồng theo hóa đơn người đó bán.
            </p>
          </div>
        </div>
      ) : (
        <SalaryEditor value={salary} onChange={setSalary} tables={tables} />
      )}
    </Modal>
  )
}

function EmployeeDetail({
  emp,
  onClose,
  onEdit,
  onDelete,
}: {
  emp: EmployeeDto | null
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const s = useSession()
  const [tab, setTab] = useState<'info' | 'salary' | 'slips'>('info')
  const [slips, setSlips] = useState<{ items: PayslipDto[]; owed: string } | null>(null)
  useEffect(() => {
    setTab('info')
    setSlips(null)
    if (emp && s.can('hr.paysheet.view'))
      void api
        .get<{ items: PayslipDto[]; owed: string }>(`/api/v1/hr/employees/${emp.id}/payslips`)
        .then(setSlips)
        .catch(() => setSlips(null))
  }, [emp])
  if (!emp) return null
  const sal = emp.salary
  const info: [string, string | null][] = [
    ['Mã nhân viên', emp.code],
    ['Mã chấm công', emp.attendanceCode],
    ['Điện thoại', emp.phone],
    ['CMND / CCCD', emp.idNumber],
    ['Ngày sinh', dmy(emp.birthDate)],
    ['Giới tính', emp.gender === 'MALE' ? 'Nam' : emp.gender === 'FEMALE' ? 'Nữ' : null],
    ['Email', emp.email],
    ['Địa chỉ', emp.address],
    ['Phòng ban', emp.department],
    ['Chức danh', emp.jobTitle],
    ['Ngày bắt đầu', dmy(emp.startDate)],
    ['Chi nhánh trả lương', emp.payBranchName],
    ['Tài khoản đăng nhập', emp.userName],
    ['Ghi chú', emp.note],
  ]
  const nameOf = (id: string) => s.me?.branches.find((b) => b.id === id)?.name ?? id
  return (
    <Modal
      open
      wide
      title={`${emp.code} · ${emp.name}`}
      onClose={onClose}
      footer={
        s.can('hr.employee.update|hr.employee.delete') && (
          <>
            {s.can('hr.employee.delete') && (
              <Button variant="danger" onClick={onDelete}>
                Xóa
              </Button>
            )}
            {s.can('hr.employee.update') && (
              <Button variant="primary" onClick={onEdit}>
                Cập nhật
              </Button>
            )}
          </>
        )
      }
    >
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'info', label: 'Thông tin' },
          ...(s.can('hr.employee.salary_view') ? [{ key: 'salary' as const, label: 'Thiết lập lương' }] : []),
          ...(slips ? [{ key: 'slips' as const, label: 'Phiếu lương' }] : []),
        ]}
      />
      {tab === 'info' && (
        <dl className="hr-dl">
          <div>
            <dt>Trạng thái</dt>
            <dd>
              <StatusBadge status={emp.status} />
            </dd>
          </div>
          {info.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v || '—'}</dd>
            </div>
          ))}
          <div>
            <dt>Chi nhánh làm việc</dt>
            <dd>{emp.branchIds.map(nameOf).join(', ')}</dd>
          </div>
        </dl>
      )}
      {tab === 'salary' && (
        <dl className="hr-dl">
          <div>
            <dt>Lương chính</dt>
            <dd>
              {sal.basis
                ? `${BASIS_LABEL[sal.basis]}: ${formatMoney(sal.baseRate)} ${BASIS_UNIT[sal.basis]}` +
                  (sal.basis === 'STANDARD_DAY' ? ` (${sal.standardDays} ngày công chuẩn)` : '')
                : 'Không có'}
            </dd>
          </div>
          <div>
            <dt>Làm thêm giờ</dt>
            <dd>
              {sal.overtimePerHour !== '0' ? `${formatMoney(sal.overtimePerHour)} / giờ` : 'Không tính'}
            </dd>
          </div>
          <div>
            <dt>Thưởng</dt>
            <dd>
              {sal.bonusTiers.length
                ? sal.bonusTiers
                    .map(
                      (t) =>
                        `Từ ${formatMoney(t.fromRevenue)}: ${t.kind === 'PERCENT' ? `${t.value}% doanh thu` : formatMoney(t.value)}`,
                    )
                    .join(' · ')
                : 'Không có'}
            </dd>
          </div>
          <div>
            <dt>Hoa hồng</dt>
            <dd>{sal.commissionTableName ?? 'Không tính'}</dd>
          </div>
          <div>
            <dt>Phụ cấp</dt>
            <dd>
              {sal.allowances.length
                ? sal.allowances
                    .map(
                      (a) =>
                        `${a.name}: ${formatMoney(a.amount)} ${a.kind === 'PER_DAY' ? '/ ngày công' : '/ kỳ'}`,
                    )
                    .join(' · ')
                : 'Không có'}
            </dd>
          </div>
          <div>
            <dt>Giảm trừ</dt>
            <dd>
              {sal.deductions.length
                ? sal.deductions
                    .map(
                      (d) =>
                        `${d.name}: ${formatMoney(d.amount)} ${d.kind === 'LATE' ? '/ lần đi muộn' : d.kind === 'EARLY' ? '/ lần về sớm' : '/ kỳ'}`,
                    )
                    .join(' · ')
                : 'Không có'}
            </dd>
          </div>
        </dl>
      )}
      {tab === 'slips' && slips && (
        <>
          <p>
            Còn nợ lương (bảng đã chốt): <b>{formatMoney(slips.owed)}</b>
          </p>
          <DataTable
            id="hr-employee-slips"
            rows={slips.items}
            rowKey={(p) => p.id}
            columns={[
              { key: 'code', title: 'Mã phiếu', width: 110 },
              { key: 'paysheetCode', title: 'Bảng lương', width: 110 },
              {
                key: 'period',
                title: 'Kỳ làm việc',
                render: (p) => `${dmy(p.periodStart)} – ${dmy(p.periodEnd)}`,
              },
              {
                key: 'paysheetStatus',
                title: 'Trạng thái',
                render: (p) => {
                  const st = SHEET_STATUS[p.paysheetStatus]
                  return st ? <Badge tone={st.tone}>{st.label}</Badge> : p.paysheetStatus
                },
              },
              { key: 'total', title: 'Tổng lương', align: 'right', render: (p) => formatMoney(p.total) },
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
    </Modal>
  )
}

export function EmployeesPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<EmployeeDto[]>([])
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  // Lọc nhiều điều kiện (như KiotViet): chi nhánh làm việc / trả lương, phòng ban, chức danh (chọn nhiều).
  const [branchBy, setBranchBy] = useState<'work' | 'pay'>('work')
  const [depts, setDepts] = useState<string[]>([])
  const [titles, setTitles] = useState<string[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState<{ emp: EmployeeDto | null } | null>(null)
  const [view, setView] = useState<EmployeeDto | null>(null)
  const [del, setDel] = useState<EmployeeDto | null>(null)
  const load = () => {
    setLoading(true)
    return api
      .get<{ items: EmployeeDto[] }>('/api/v1/hr/employees', {
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(status ? { status } : {}),
        ...(branchBy === 'pay' ? { branchBy } : {}),
      })
      .then((r) => {
        setRows(r.items)
        setErr(null)
      })
      .catch(setErr)
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    const t = setTimeout(() => void load(), 250)
    return () => clearTimeout(t)
  }, [s.branchId, q, status, branchBy])
  // Phòng ban / chức danh lấy từ danh sách đang có (danh sách nhân viên tải đủ, không chia trang máy chủ).
  const opts = (k: 'department' | 'jobTitle') =>
    [...new Set(rows.map((e) => e[k]?.trim()).filter((x): x is string => !!x))]
      .sort((a, b) => a.localeCompare(b, 'vi'))
      .map((x) => ({ value: x, label: x }))
  const shown = rows.filter(
    (e) =>
      (!depts.length || depts.includes(e.department?.trim() ?? '')) &&
      (!titles.length || titles.includes(e.jobTitle?.trim() ?? '')),
  )
  return (
    <div className="k-page">
      <PageHeader
        title="Nhân viên"
        actions={
          s.can('hr.employee.create') && (
            <Button variant="primary" onClick={() => setForm({ emp: null })}>
              + Nhân viên
            </Button>
          )
        }
      />
      <ErrorBanner error={err} />
      <DataTable
        id="hr-employees"
        rows={shown}
        loading={loading}
        rowKey={(e) => e.id}
        onRowClick={setView}
        exportName="nhan-vien"
        toolbar={
          <div className="hr-toolbar">
            <input
              className="k-input"
              aria-label="Tìm nhân viên"
              placeholder="Tìm theo mã, tên, số điện thoại"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="k-select"
              aria-label="Trạng thái"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="ACTIVE">Đang làm việc</option>
              <option value="INACTIVE">Đã nghỉ</option>
              <option value="">Tất cả</option>
            </select>
            <select
              className="k-select"
              aria-label="Lọc theo chi nhánh"
              value={branchBy}
              onChange={(e) => setBranchBy(e.target.value as 'work' | 'pay')}
            >
              <option value="work">Chi nhánh làm việc</option>
              <option value="pay">Chi nhánh trả lương</option>
            </select>
            {opts('department').length > 0 && (
              <MultiSelect label="Phòng ban" options={opts('department')} value={depts} onChange={setDepts} />
            )}
            {opts('jobTitle').length > 0 && (
              <MultiSelect label="Chức danh" options={opts('jobTitle')} value={titles} onChange={setTitles} />
            )}
          </div>
        }
        empty="Chưa có nhân viên ở chi nhánh này."
        columns={[
          { key: 'code', title: 'Mã nhân viên', width: 120 },
          { key: 'attendanceCode', title: 'Mã chấm công', width: 120, hidden: true },
          { key: 'name', title: 'Tên nhân viên' },
          { key: 'phone', title: 'Điện thoại', width: 130 },
          { key: 'jobTitle', title: 'Chức danh', width: 140 },
          { key: 'department', title: 'Phòng ban', width: 140, hidden: true },
          { key: 'userName', title: 'Tài khoản', width: 150 },
          {
            key: 'basis',
            title: 'Lương chính',
            width: 200,
            render: (e) =>
              e.salary.basis ? `${formatMoney(e.salary.baseRate)} ${BASIS_UNIT[e.salary.basis]}` : '—',
            exportValue: (e) => (e.salary.basis ? `${e.salary.baseRate} ${BASIS_UNIT[e.salary.basis]}` : ''),
          },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 150,
            render: (e) => <StatusBadge status={e.status} />,
          },
        ]}
      />
      <EmployeeForm
        open={!!form}
        emp={form?.emp ?? null}
        onClose={() => setForm(null)}
        onSaved={(e) => {
          setForm(null)
          setView(null)
          toast.success(`Đã lưu ${e.name}`)
          void load()
        }}
      />
      <EmployeeDetail
        emp={view}
        onClose={() => setView(null)}
        onEdit={() => setForm({ emp: view })}
        onDelete={() => setDel(view)}
      />
      <ConfirmDialog
        open={!!del}
        danger
        title={`Xóa nhân viên ${del?.name ?? ''}`}
        message="Lịch sử chấm công và phiếu lương vẫn giữ. Lịch làm việc từ hôm nay trở đi bị gỡ."
        onClose={() => setDel(null)}
        onConfirm={async () => {
          const e = del!
          setDel(null)
          try {
            await api.del(`/api/v1/hr/employees/${e.id}`)
            setView(null)
            toast.success(`Đã xóa ${e.name}`)
            void load()
          } catch (x) {
            toast.error(x)
          }
        }}
      />
    </div>
  )
}
