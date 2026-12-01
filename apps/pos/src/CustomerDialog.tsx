/**
 * F4 — chọn khách của chi nhánh đang làm (QĐ-09) trên danh mục đệm; "+" thêm nhanh (tên + SĐT).
 * Mất mạng (S19): tạo "khách tạm" trên máy (id do máy sinh) — khi gửi hóa đơn, máy chủ tạo khách thật cùng id
 * hoặc gộp vào khách trùng SĐT trong chi nhánh.
 * Không chọn = Khách lẻ (QĐ-13: không nợ, không giữ tiền).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CustomerDto } from '@kiot/api-client'
import { Button, ErrorBanner, Modal, TextField, formatMoney } from '@kiot/ui'
import { api } from './api'
import type { Catalog, PosCustomer } from './catalog'
import { fold } from './catalog'
import { db } from './db'

export function CustomerDialog({
  open,
  catalog,
  onClose,
  onPick,
  canCreate,
  online = true,
}: {
  open: boolean
  catalog: Catalog
  onClose: () => void
  onPick: (c: PosCustomer | null) => void
  canCreate: boolean
  online?: boolean
}) {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) {
      setQ('')
      setAdding(false)
      setErr(null)
      setTimeout(() => input.current?.focus(), 0)
    }
  }, [open])
  const list = useMemo(() => catalog.searchCustomers(q), [catalog, q])
  const create = async () => {
    setBusy(true)
    setErr(null)
    try {
      if (!online) {
        const id = crypto.randomUUID()
        const ph = phone.trim().replace(/[\s.-]/g, '') || null
        if (ph && [...catalog.customers.values()].some((c) => c.phone === ph))
          throw new Error(`SĐT ${ph} đã có khách — tìm và chọn khách đó`)
        const row = {
          id,
          code: 'KH tạm',
          branch_id: catalog.branchId,
          name: name.trim(),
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
          debtLimit: null,
          debtDaysLimit: null,
          oldestOpenDebtAt: null,
          groupIds: [],
          search: fold(`${row.name} ${ph ?? ''}`),
          temp: true,
        }
        catalog.customers.set(id, pc)
        onPick(pc)
        return
      }
      const c = await api.post<CustomerDto>('/api/v1/partners/customers', {
        name: name.trim(),
        phone: phone.trim() || null,
      })
      const pc: PosCustomer = {
        id: c.id,
        code: c.code,
        name: c.name,
        phone: c.phone,
        subPhone: c.subPhone,
        debt: c.debt ?? '0',
        debtLimit: c.debtLimit,
        debtDaysLimit: c.debtDaysLimit,
        oldestOpenDebtAt: null,
        groupIds: c.groupIds ?? [],
        search: fold(`${c.code} ${c.name} ${c.phone ?? ''}`),
      }
      catalog.customers.set(pc.id, pc)
      onPick(pc)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} title={adding ? 'Thêm khách hàng' : 'Chọn khách hàng (F4)'} onClose={onClose}>
      {adding ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <ErrorBanner error={err} />
          <TextField label="Tên khách" value={name} onChange={setName} autoFocus name="customerName" />
          <TextField label="Số điện thoại" value={phone} onChange={setPhone} name="customerPhone" />
          <div className="p-row" style={{ justifyContent: 'flex-end' }}>
            <Button type="button" onClick={() => setAdding(false)}>
              Quay lại
            </Button>
            <Button variant="primary" type="submit" disabled={!name.trim() || busy}>
              Lưu và chọn
            </Button>
          </div>
        </form>
      ) : (
        <>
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
              <Button
                onClick={() => {
                  setAdding(true)
                  setName(/\d/.test(q) ? '' : q)
                  setPhone(/^\d+$/.test(q.trim()) ? q.trim() : '')
                }}
                aria-label="Thêm khách hàng"
              >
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
                className="k-suggest__item"
                onMouseDown={() => onPick(c)}
              >
                <b>{c.name}</b> <span className="k-muted">{c.code}</span> {c.phone ?? ''}
                {c.debt !== '0' && c.debt !== '0.00' && (
                  <span className="p-debt"> · nợ {formatMoney(c.debt)}</span>
                )}
              </div>
            ))}
            {q && !list.length && <div className="k-muted">Không tìm thấy khách ở chi nhánh này.</div>}
          </div>
          <div className="p-row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <Button onClick={() => onPick(null)}>Khách lẻ</Button>
          </div>
        </>
      )}
    </Modal>
  )
}
