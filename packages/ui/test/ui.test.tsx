// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '@kiot/api-client'
import { toD } from '@kiot/domain-core'
import {
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  MoneyInput,
  QtyInput,
  errorText,
  formatMoney,
  formatQty,
  parseDecimalText,
  rangeToIso,
  toCsv,
  DATE_PRESETS,
} from '../src'

afterEach(cleanup)

describe('định dạng số kiểu Việt Nam (chuỗi, không qua number)', () => {
  it('format / parse', () => {
    expect(formatMoney('1234567')).toBe('1.234.567')
    expect(formatMoney('-50000')).toBe('-50.000')
    expect(formatQty('0.335')).toBe('0,335')
    expect(formatQty('12.5000')).toBe('12,5')
    expect(parseDecimalText('1.234.567', 0)).toEqual({ value: '1234567', display: '1.234.567' })
    expect(parseDecimalText('0,33', 4)).toEqual({ value: '0.33', display: '0,33' })
    expect(parseDecimalText('1,23456', 4)?.value).toBe('1.2345')
    expect(parseDecimalText('12a', 0)).toBeNull()
    expect(parseDecimalText('1,5', 0)).toBeNull()
    expect(parseDecimalText('-5', 0)).toBeNull()
    expect(parseDecimalText('-5', 0, true)?.value).toBe('-5')
    expect(formatMoney('99999999999999999')).toBe('99.999.999.999.999.999') // vượt giới hạn number vẫn đúng
  })
})

function Sum({ scale }: { scale: 'money' | 'qty' }) {
  const [vals, setVals] = useState(['', '', '', '', ''])
  const total = vals.reduce((s, v) => s.plus(v || '0'), toD('0'))
  const Input = scale === 'money' ? MoneyInput : QtyInput
  return (
    <div>
      {vals.map((v, i) => (
        <Input
          key={i}
          aria-label={`o${i}`}
          value={v}
          onChange={(nv) => setVals((x) => x.map((y, j) => (j === i ? nv : y)))}
        />
      ))}
      <output data-testid="total">{total.toString()}</output>
    </div>
  )
}

describe('MoneyInput / QtyInput', () => {
  it('cộng nhiều số lẻ liên tiếp không lệch (0,1 + 0,2 … = đúng)', async () => {
    const u = userEvent.setup()
    render(<Sum scale="qty" />)
    for (const [i, t] of ['0,1', '0,2', '0,335', '1,0005', '0,0001'].entries())
      await u.type(screen.getByLabelText(`o${i}`), t)
    expect(screen.getByTestId('total').textContent).toBe('1.6356')
  })

  it('tiền: hiện dấu nghìn khi gõ, trả chuỗi số nguyên; chặn ký tự lạ và số lẻ', async () => {
    const u = userEvent.setup()
    render(<Sum scale="money" />)
    const a = screen.getByLabelText('o0') as HTMLInputElement
    await u.type(a, '1234567')
    expect(a.value).toBe('1.234.567')
    await u.type(a, 'x,') // chữ và dấu phẩy (tiền không có số lẻ) bị bỏ
    expect(a.value).toBe('1.234.567')
    await u.type(screen.getByLabelText('o1'), '3')
    expect(screen.getByTestId('total').textContent).toBe('1234570')
  })

  it('giá trị đổi từ ngoài → hiển thị lại', () => {
    const { rerender } = render(<MoneyInput aria-label="m" value="1000" onChange={() => {}} />)
    expect((screen.getByLabelText('m') as HTMLInputElement).value).toBe('1.000')
    rerender(<MoneyInput aria-label="m" value="2500000" onChange={() => {}} />)
    expect((screen.getByLabelText('m') as HTMLInputElement).value).toBe('2.500.000')
  })
})

describe('Hiển thị lỗi theo mã', () => {
  it('lỗi 422 hiện đúng câu tiếng Việt của máy chủ; thiếu câu → câu dự phòng theo mã', () => {
    const e = new ApiError(422, 'STOCK_INSUFFICIENT', 'Tồn kho không đủ: Sữa tươi (còn 2, cần 5)')
    render(<ErrorBanner error={e} />)
    expect(screen.getByRole('alert').textContent).toBe('Tồn kho không đủ: Sữa tươi (còn 2, cần 5)')
    expect(errorText(new ApiError(422, 'WALKIN_DEBT_NOT_ALLOWED', ''))).toBe(
      'Khách lẻ không được ghi nợ — thu đủ tiền hoặc chọn khách hàng',
    )
    expect(errorText(new ApiError(0, 'NETWORK_ERROR', ''))).toBe('Không kết nối được máy chủ')
  })
  it('VALIDATION_FAILED liệt kê từng trường', () => {
    const e = new ApiError(400, 'VALIDATION_FAILED', 'Dữ liệu không hợp lệ', {
      fields: { username: ['username phải có 3 ký tự'] },
    })
    render(<ErrorBanner error={e} />)
    expect(screen.getByRole('alert').textContent).toContain('Tên đăng nhập: phải có 3 ký tự')
  })
  it('tên trường tiếng Anh đổi sang tiếng Việt, dòng đánh số từ 1', () => {
    const e = new ApiError(400, 'VALIDATION_FAILED', 'Dữ liệu không hợp lệ', {
      fields: { 'lines.0.qty': ['tối đa 4 số lẻ'] },
    })
    render(<ErrorBanner error={e} />)
    expect(screen.getByRole('alert').textContent).toContain('Dòng hàng 1 · Số lượng: tối đa 4 số lẻ')
  })
})

describe('Hộp xác nhận hủy', () => {
  it('bắt nhập lý do mới cho bấm', async () => {
    const u = userEvent.setup()
    const ok = vi.fn()
    render(
      <ConfirmDialog
        open
        title="Hủy phiếu"
        requireReason
        confirmText="Hủy phiếu"
        danger
        onConfirm={ok}
        onClose={() => {}}
      />,
    )
    const btn = screen.getByRole('button', { name: 'Hủy phiếu' })
    expect((btn as HTMLButtonElement).disabled).toBe(true)
    await u.type(screen.getByLabelText('Lý do *'), 'Nhập nhầm')
    await u.click(btn)
    expect(ok).toHaveBeenCalledWith('Nhập nhầm')
  })
})

describe('DataTable', () => {
  const cols = [
    { key: 'code', title: 'Mã' },
    { key: 'name', title: 'Tên' },
    {
      key: 'amount',
      title: 'Tiền',
      align: 'right' as const,
      render: (r: { amount: string }) => formatMoney(r.amount),
      exportValue: (r: { amount: string }) => r.amount,
    },
  ]
  const rows = [
    { code: 'A1', name: 'Bánh "quy"', amount: '12000' },
    { code: 'A2', name: 'Kẹo, ngọt', amount: '5000' },
  ]
  it('chọn cột ẩn/hiện', async () => {
    const u = userEvent.setup()
    render(<DataTable id="t1" columns={cols} rows={rows} rowKey={(r) => r.code} />)
    expect(screen.getByText('12.000')).toBeTruthy()
    await u.click(screen.getByRole('button', { name: 'Chọn cột' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tiền' }))
    expect(screen.queryByText('12.000')).toBeNull()
  })
  it('xuất CSV đúng định dạng Excel (BOM, thoát dấu nháy/phẩy)', () => {
    const csv = toCsv(cols, rows)
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Mã,Tên,Tiền',
      'A1,"Bánh ""quy""",12000',
      'A2,"Kẹo, ngọt",5000',
    ])
  })
})

describe('Khoảng thời gian', () => {
  it('chọn nhanh theo ngày kinh doanh, đổi ra mốc giờ VN', () => {
    const p = Object.fromEntries(DATE_PRESETS.map((x) => [x.key, x.range('2026-03-01')]))
    expect(p.yesterday).toEqual({ from: '2026-02-28', to: '2026-02-28' })
    expect(p.lastMonth).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(p['7d']).toEqual({ from: '2026-02-23', to: '2026-03-01' })
    expect(rangeToIso({ from: '2026-11-29', to: '2026-11-30' })).toEqual({
      from: '2026-11-29T00:00:00+07:00',
      to: '2026-12-01T00:00:00+07:00',
    })
  })
})
