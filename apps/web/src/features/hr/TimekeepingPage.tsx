/**
 * Lịch làm việc + Bảng chấm công (NV1 — CR-038, học theo KiotViet): lưới tuần nhân viên × ngày.
 * - Lịch: bấm "+" ở ô để xếp ca, "Xếp lịch" để xếp nhiều người / nhiều ngày / lặp theo thứ; ✕ gỡ ca.
 * - Chấm công: mỗi ca trong ô là 1 nút — bấm để chấm (Đi làm / Nghỉ có phép / Nghỉ không phép, giờ vào / ra);
 *   "Đủ ca" ở tiêu đề ngày chấm "Đi làm" cho mọi ca đã xếp chưa chấm của ngày đó.
 */
import { useEffect, useMemo, useState } from 'react'
import type {
  AttendanceDto,
  AttendanceStatusDto,
  EmployeeDto,
  WorkScheduleDto,
  WorkShiftDto,
} from '@kiot/api-client'
import {
  Button,
  Checkbox,
  ConfirmDialog,
  ErrorBanner,
  Field,
  Modal,
  PageHeader,
  SelectField,
  StatusBadge,
  TextField,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import {
  ATT_LABEL,
  WEEKDAY,
  addDays,
  dm,
  loadEmployees,
  loadShifts,
  minutesText,
  mondayOf,
  ymd,
} from './shared'
import './hr.css'

function ShiftsDialog({
  open,
  onClose,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const toast = useToast()
  const [rows, setRows] = useState<WorkShiftDto[]>([])
  const [edit, setEdit] = useState<Partial<WorkShiftDto> | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [del, setDel] = useState<WorkShiftDto | null>(null)
  const load = () => loadShifts(true).then(setRows).catch(setErr)
  useEffect(() => {
    if (open) void load()
  }, [open])
  if (!open) return null
  const save = async () => {
    setErr(null)
    const body = {
      name: edit!.name ?? '',
      startTime: edit!.startTime ?? '',
      endTime: edit!.endTime ?? '',
      status: edit!.status,
    }
    try {
      if (edit!.id) await api.put(`/api/v1/hr/shifts/${edit!.id}`, body)
      else await api.post('/api/v1/hr/shifts', body)
      setEdit(null)
      await load()
      onChanged()
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <Modal open wide title="Ca làm việc" onClose={onClose}>
      <ErrorBanner error={err} />
      <table className="k-table">
        <thead>
          <tr>
            <th>Tên ca</th>
            <th>Giờ làm</th>
            <th>Thời lượng</th>
            <th>Trạng thái</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>
                {r.startTime} – {r.endTime}
              </td>
              <td>{minutesText(r.minutes)}</td>
              <td>
                <StatusBadge status={r.status} />
              </td>
              <td style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <Button size="sm" onClick={() => setEdit(r)}>
                  Sửa
                </Button>
                <Button size="sm" variant="danger" onClick={() => setDel(r)}>
                  Xóa
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit ? (
        <div className="hr-block">
          <h4>{edit.id ? `Sửa ca ${edit.name}` : 'Thêm ca'}</h4>
          <div className="hr-grid3">
            <TextField
              label="Tên ca"
              value={edit.name ?? ''}
              onChange={(v) => setEdit({ ...edit, name: v })}
            />
            <Field label="Bắt đầu">
              <input
                type="time"
                className="k-input"
                aria-label="Giờ bắt đầu"
                value={edit.startTime ?? ''}
                onChange={(e) => setEdit({ ...edit, startTime: e.target.value })}
              />
            </Field>
            <Field label="Kết thúc (nhỏ hơn giờ bắt đầu = ca qua đêm)">
              <input
                type="time"
                className="k-input"
                aria-label="Giờ kết thúc"
                value={edit.endTime ?? ''}
                onChange={(e) => setEdit({ ...edit, endTime: e.target.value })}
              />
            </Field>
            {edit.id && (
              <SelectField
                label="Trạng thái"
                value={edit.status ?? 'ACTIVE'}
                onChange={(v) => setEdit({ ...edit, status: v as 'ACTIVE' | 'INACTIVE' })}
                options={[
                  { value: 'ACTIVE', label: 'Đang dùng' },
                  { value: 'INACTIVE', label: 'Ngừng dùng' },
                ]}
              />
            )}
          </div>
          <div className="hr-row" style={{ marginTop: 12 }}>
            <Button onClick={() => setEdit(null)}>Bỏ qua</Button>
            <Button variant="primary" onClick={() => void save()}>
              Lưu ca
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="primary" onClick={() => setEdit({ name: '', startTime: '08:00', endTime: '17:00' })}>
          + Thêm ca
        </Button>
      )}
      <ConfirmDialog
        open={!!del}
        danger
        title={`Xóa ca ${del?.name ?? ''}`}
        message="Lịch làm việc của ca này bị gỡ. Ca đã có chấm công thì chỉ ngừng dùng được."
        onClose={() => setDel(null)}
        onConfirm={async () => {
          const r = del!
          setDel(null)
          try {
            await api.del(`/api/v1/hr/shifts/${r.id}`)
            await load()
            onChanged()
          } catch (e) {
            toast.error(e)
          }
        }}
      />
    </Modal>
  )
}

function BulkSchedule({
  open,
  employees,
  shifts,
  weekStart,
  onClose,
  onDone,
}: {
  open: boolean
  employees: EmployeeDto[]
  shifts: WorkShiftDto[]
  weekStart: string
  onClose: () => void
  onDone: (added: number) => void
}) {
  const [emps, setEmps] = useState<string[]>([])
  const [sh, setSh] = useState<string[]>([])
  const [from, setFrom] = useState(weekStart)
  const [to, setTo] = useState(addDays(weekStart, 6))
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6])
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setFrom(weekStart)
    setTo(addDays(weekStart, 6))
  }, [open, weekStart])
  if (!open) return null
  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  return (
    <Modal
      open
      wide
      title="Xếp lịch làm việc"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!emps.length || !sh.length}
            onClick={async () => {
              setErr(null)
              try {
                const r = await api.post<{ added: number }>('/api/v1/hr/schedules', {
                  employeeIds: emps,
                  shiftIds: sh,
                  from,
                  to,
                  weekdays: days.length === 7 ? null : days,
                })
                onDone(r.added)
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Xếp lịch
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="hr-block">
        <h4>Nhân viên</h4>
        <div className="hr-chips">
          <label className={'hr-chip' + (emps.length === employees.length ? ' is-on' : '')}>
            <input
              type="checkbox"
              checked={emps.length === employees.length && employees.length > 0}
              onChange={(e) => setEmps(e.target.checked ? employees.map((x) => x.id) : [])}
            />
            Tất cả
          </label>
          {employees.map((e) => (
            <label key={e.id} className={'hr-chip' + (emps.includes(e.id) ? ' is-on' : '')}>
              <input
                type="checkbox"
                checked={emps.includes(e.id)}
                onChange={() => toggle(emps, setEmps, e.id)}
              />
              {e.name}
            </label>
          ))}
        </div>
      </div>
      <div className="hr-block">
        <h4>Ca</h4>
        <div className="hr-chips">
          {shifts.map((s) => (
            <label key={s.id} className={'hr-chip' + (sh.includes(s.id) ? ' is-on' : '')}>
              <input type="checkbox" checked={sh.includes(s.id)} onChange={() => toggle(sh, setSh, s.id)} />
              {s.name} ({s.startTime}–{s.endTime})
            </label>
          ))}
        </div>
      </div>
      <div className="hr-block">
        <h4>Thời gian</h4>
        <div className="hr-grid3">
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
        <div className="hr-chips" style={{ marginTop: 8 }}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <Checkbox
              key={d}
              label={WEEKDAY[d]!}
              checked={days.includes(d)}
              onChange={(v) => setDays(v ? [...days, d] : days.filter((x) => x !== d))}
            />
          ))}
        </div>
        <p className="k-muted">Lặp lại vào các thứ đã chọn trong khoảng ngày. Ô đã có ca thì giữ nguyên.</p>
      </div>
    </Modal>
  )
}

function AttendanceDialog({
  open,
  emp,
  shift,
  date,
  current,
  onClose,
  onSaved,
}: {
  open: boolean
  emp: EmployeeDto | null
  shift: WorkShiftDto | null
  date: string
  current: AttendanceDto | null
  onClose: () => void
  onSaved: () => void
}) {
  const [status, setStatus] = useState<AttendanceStatusDto>('WORKED')
  const [inT, setIn] = useState('')
  const [outT, setOut] = useState('')
  const [ot, setOt] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setStatus(current?.status ?? 'WORKED')
    setIn(current?.checkIn ?? shift?.startTime ?? '')
    setOut(current?.checkOut ?? shift?.endTime ?? '')
    setOt(
      current && current.checkOut === null && current.overtimeMinutes ? String(current.overtimeMinutes) : '',
    )
    setNote(current?.note ?? '')
  }, [open, current, shift])
  if (!open || !emp || !shift) return null
  return (
    <Modal
      open
      title={`Chấm công — ${emp.name}`}
      onClose={onClose}
      footer={
        <>
          {current && (
            <Button
              variant="danger"
              onClick={async () => {
                try {
                  await api.del(`/api/v1/hr/attendances/${current.id}`)
                  onSaved()
                } catch (e) {
                  setErr(e)
                }
              }}
            >
              Bỏ chấm công
            </Button>
          )}
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            onClick={async () => {
              setErr(null)
              try {
                await api.put('/api/v1/hr/attendances', {
                  employeeId: emp.id,
                  shiftId: shift.id,
                  workDate: date,
                  status,
                  checkIn: status === 'WORKED' ? inT || null : null,
                  checkOut: status === 'WORKED' ? outT || null : null,
                  overtimeMinutes: status === 'WORKED' && ot ? Number.parseInt(ot, 10) : null,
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
      }
    >
      <ErrorBanner error={err} />
      <p className="k-muted">
        {shift.name} ({shift.startTime}–{shift.endTime}) · {dm(date)}/{date.slice(0, 4)}
      </p>
      <div className="hr-chips" role="radiogroup" aria-label="Trạng thái chấm công">
        {(Object.keys(ATT_LABEL) as AttendanceStatusDto[]).map((k) => (
          <label key={k} className={'hr-chip' + (status === k ? ' is-on' : '')}>
            <input type="radio" name="att" checked={status === k} onChange={() => setStatus(k)} />
            {ATT_LABEL[k]}
          </label>
        ))}
      </div>
      {status === 'WORKED' && (
        <div className="hr-grid3" style={{ marginTop: 12 }}>
          <Field label="Giờ vào">
            <input
              type="time"
              className="k-input"
              aria-label="Giờ vào"
              value={inT}
              onChange={(e) => setIn(e.target.value)}
            />
          </Field>
          <Field label="Giờ ra">
            <input
              type="time"
              className="k-input"
              aria-label="Giờ ra"
              value={outT}
              onChange={(e) => setOut(e.target.value)}
            />
          </Field>
          <TextField
            label="Phút làm thêm (bỏ trống = tự tính)"
            value={ot}
            onChange={(v) => setOt(v.replace(/\D/g, ''))}
          />
        </div>
      )}
      <TextField label="Ghi chú" value={note} onChange={setNote} />
      {current && current.status === 'WORKED' && (
        <p className="k-muted">
          Đã tính: làm {minutesText(current.workedMinutes)}
          {current.lateMinutes ? ` · đi muộn ${minutesText(current.lateMinutes)}` : ''}
          {current.earlyMinutes ? ` · về sớm ${minutesText(current.earlyMinutes)}` : ''}
          {current.overtimeMinutes ? ` · làm thêm ${minutesText(current.overtimeMinutes)}` : ''}
        </p>
      )}
    </Modal>
  )
}

function attClass(a: AttendanceDto | undefined) {
  if (!a) return ''
  if (a.status === 'LEAVE_PAID') return ' is-leave'
  if (a.status === 'LEAVE_UNPAID') return ' is-absent'
  return a.lateMinutes || a.earlyMinutes ? ' is-warn' : ' is-worked'
}

function WeekPage({ mode }: { mode: 'schedule' | 'timesheet' }) {
  const s = useSession()
  const toast = useToast()
  const manage = s.can('hr.timekeeping.manage')
  const today = ymd(new Date())
  const [week, setWeek] = useState(mondayOf(today))
  const [emps, setEmps] = useState<EmployeeDto[]>([])
  const [shifts, setShifts] = useState<WorkShiftDto[]>([])
  const [sched, setSched] = useState<WorkScheduleDto[]>([])
  const [att, setAtt] = useState<AttendanceDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [shiftDlg, setShiftDlg] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [adding, setAdding] = useState<{ emp: string; date: string } | null>(null)
  const [chk, setChk] = useState<{ emp: EmployeeDto; shift: WorkShiftDto; date: string } | null>(null)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week])
  const load = async () => {
    try {
      const [e, sh, sc, at] = await Promise.all([
        loadEmployees(),
        loadShifts(true),
        api.get<{ items: WorkScheduleDto[] }>('/api/v1/hr/schedules', { from: days[0]!, to: days[6]! }),
        mode === 'timesheet'
          ? api.get<{ items: AttendanceDto[] }>('/api/v1/hr/attendances', { from: days[0]!, to: days[6]! })
          : Promise.resolve({ items: [] as AttendanceDto[] }),
      ])
      setEmps(e)
      setShifts(sh)
      setSched(sc.items)
      setAtt(at.items)
      setErr(null)
    } catch (x) {
      setErr(x)
    }
  }
  useEffect(() => {
    void load()
  }, [s.branchId, week, mode])
  const shiftById = new Map(shifts.map((x) => [x.id, x]))
  const activeShifts = shifts.filter((x) => x.status === 'ACTIVE')
  const attOf = (emp: string, shift: string, date: string) =>
    att.find((a) => a.employeeId === emp && a.shiftId === shift && a.workDate === date)
  const cellShifts = (emp: string, date: string) => {
    const ids = new Set(
      sched.filter((x) => x.employeeId === emp && x.workDate === date).map((x) => x.shiftId),
    )
    if (mode === 'timesheet')
      for (const a of att) if (a.employeeId === emp && a.workDate === date) ids.add(a.shiftId)
    return [...ids]
      .map((id) => shiftById.get(id))
      .filter((x): x is WorkShiftDto => !!x)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
  }
  const addSchedule = async (emp: string, date: string, shiftId: string) => {
    try {
      await api.post('/api/v1/hr/schedules', {
        employeeIds: [emp],
        shiftIds: [shiftId],
        from: date,
        to: date,
      })
      setAdding(null)
      await load()
    } catch (e) {
      toast.error(e)
    }
  }
  const removeSchedule = async (id: string) => {
    try {
      await api.post('/api/v1/hr/schedules/remove', { ids: [id] })
      await load()
    } catch (e) {
      toast.error(e)
    }
  }
  const fillDay = async (date: string) => {
    const items = sched
      .filter((x) => x.workDate === date && !attOf(x.employeeId, x.shiftId, date))
      .map((x) => ({
        employeeId: x.employeeId,
        shiftId: x.shiftId,
        workDate: date,
        status: 'WORKED' as const,
      }))
    if (!items.length) return toast.success('Các ca đã xếp của ngày này đều đã chấm')
    try {
      await api.post('/api/v1/hr/attendances/bulk', { items })
      toast.success(`Đã chấm "Đi làm" ${items.length} ca`)
      await load()
    } catch (e) {
      toast.error(e)
    }
  }
  const title = mode === 'schedule' ? 'Lịch làm việc' : 'Bảng chấm công'
  return (
    <div className="k-page">
      <PageHeader
        title={title}
        actions={
          <div className="hr-toolbar">
            {manage && mode === 'schedule' && <Button onClick={() => setShiftDlg(true)}>Ca làm việc</Button>}
            {manage && mode === 'schedule' && (
              <Button
                variant="primary"
                disabled={!activeShifts.length || !emps.length}
                onClick={() => setBulk(true)}
              >
                Xếp lịch
              </Button>
            )}
          </div>
        }
      />
      <ErrorBanner error={err} />
      <div className="hr-toolbar">
        <div className="hr-week-nav">
          <Button size="sm" aria-label="Tuần trước" onClick={() => setWeek(addDays(week, -7))}>
            ‹
          </Button>
          <b>
            {dm(days[0]!)} – {dm(days[6]!)}/{days[6]!.slice(0, 4)}
          </b>
          <Button size="sm" aria-label="Tuần sau" onClick={() => setWeek(addDays(week, 7))}>
            ›
          </Button>
          <Button size="sm" onClick={() => setWeek(mondayOf(today))}>
            Tuần này
          </Button>
        </div>
        {!shifts.length && (
          <span className="k-muted">Chưa có ca làm việc — vào Lịch làm việc → Ca làm việc để thêm.</span>
        )}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="hr-week">
          <thead>
            <tr>
              <th>Nhân viên</th>
              {days.map((d, i) => (
                <th key={d} className={d === today ? 'is-today' : ''}>
                  {WEEKDAY[(i + 1) % 7]} {dm(d)}
                  {mode === 'timesheet' && manage && (
                    <Button size="sm" variant="ghost" onClick={() => void fillDay(d)}>
                      ✓ Đủ ca
                    </Button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {emps.length === 0 && (
              <tr>
                <td colSpan={8} className="k-muted">
                  Chưa có nhân viên đang làm việc ở chi nhánh này.
                </td>
              </tr>
            )}
            {emps.map((e) => (
              <tr key={e.id}>
                <td className="hr-emp">
                  {e.name}
                  <small>{e.code}</small>
                </td>
                {days.map((d) => (
                  <td key={d}>
                    <div className="hr-cell">
                      {cellShifts(e.id, d).map((sh) => {
                        const sc = sched.find(
                          (x) => x.employeeId === e.id && x.shiftId === sh.id && x.workDate === d,
                        )
                        if (mode === 'schedule')
                          return (
                            <span key={sh.id} className="hr-shift">
                              <span>
                                {sh.name}
                                <br />
                                <small>
                                  {sh.startTime}–{sh.endTime}
                                </small>
                              </span>
                              {manage && sc && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Gỡ ${sh.name} ${dm(d)} của ${e.name}`}
                                  onClick={() => void removeSchedule(sc.id)}
                                >
                                  ✕
                                </Button>
                              )}
                            </span>
                          )
                        const a = attOf(e.id, sh.id, d)
                        return (
                          <button
                            key={sh.id}
                            type="button"
                            className={'hr-shift' + attClass(a)}
                            disabled={!manage}
                            onClick={() => setChk({ emp: e, shift: sh, date: d })}
                          >
                            <span>
                              {sh.name}
                              <br />
                              <small>
                                {a
                                  ? a.status === 'WORKED'
                                    ? `${a.checkIn ?? sh.startTime}–${a.checkOut ?? sh.endTime}`
                                    : ATT_LABEL[a.status]
                                  : 'Chưa chấm công'}
                              </small>
                            </span>
                          </button>
                        )
                      })}
                      {manage &&
                        activeShifts.length > 0 &&
                        (adding?.emp === e.id && adding.date === d ? (
                          <select
                            className="k-select"
                            aria-label={`Chọn ca ${dm(d)} cho ${e.name}`}
                            autoFocus
                            value=""
                            onBlur={() => setAdding(null)}
                            onChange={(x) => {
                              const id = x.target.value
                              if (!id) return
                              if (mode === 'schedule') void addSchedule(e.id, d, id)
                              else {
                                setAdding(null)
                                setChk({ emp: e, shift: shiftById.get(id)!, date: d })
                              }
                            }}
                          >
                            <option value="">Chọn ca…</option>
                            {activeShifts.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name} ({x.startTime}–{x.endTime})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <button
                            type="button"
                            className="hr-add"
                            aria-label={`Thêm ca ${dm(d)} cho ${e.name}`}
                            onClick={() => setAdding({ emp: e.id, date: d })}
                          >
                            +
                          </button>
                        ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mode === 'timesheet' && (
        <div className="hr-legend">
          <span>
            <i style={{ background: 'var(--k-primary-soft)' }} />
            Đúng giờ
          </span>
          <span>
            <i style={{ background: 'var(--k-accent-soft)' }} />
            Đi muộn / về sớm
          </span>
          <span>
            <i style={{ background: '#eef6f1' }} />
            Nghỉ có phép
          </span>
          <span>
            <i style={{ background: '#fbeeee' }} />
            Nghỉ không phép
          </span>
          <span>
            <i style={{ background: 'var(--k-bg-soft)', border: '1px solid var(--k-border)' }} />
            Chưa chấm công
          </span>
        </div>
      )}
      <ShiftsDialog open={shiftDlg} onClose={() => setShiftDlg(false)} onChanged={() => void load()} />
      <BulkSchedule
        open={bulk}
        employees={emps}
        shifts={activeShifts}
        weekStart={week}
        onClose={() => setBulk(false)}
        onDone={(n) => {
          setBulk(false)
          toast.success(`Đã xếp thêm ${n} ca`)
          void load()
        }}
      />
      <AttendanceDialog
        open={!!chk}
        emp={chk?.emp ?? null}
        shift={chk?.shift ?? null}
        date={chk?.date ?? ''}
        current={chk ? (attOf(chk.emp.id, chk.shift.id, chk.date) ?? null) : null}
        onClose={() => setChk(null)}
        onSaved={() => {
          setChk(null)
          void load()
        }}
      />
    </div>
  )
}

export const SchedulePage = () => <WeekPage key="schedule" mode="schedule" />
export const TimesheetPage = () => <WeekPage key="timesheet" mode="timesheet" />
