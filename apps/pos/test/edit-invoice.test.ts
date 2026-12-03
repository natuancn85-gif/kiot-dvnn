/** Vòng 5 (KV-027): sửa hóa đơn ở máy bán — tiền đã trả ở bản cũ chuyển sang bản mới, cắt bớt khi hóa đơn giảm. */
import { describe, expect, it } from 'vitest'
import { toD } from '@kiot/domain-core'
import { carriedPayments } from '../src/cart'
import { keepOpenRequest, takeOpenRequest } from '../src/open-request'

describe('sửa hóa đơn ở máy bán', () => {
  const paid = [
    { method: 'CASH', amount: '50000' },
    { method: 'BANK_TRANSFER', amount: '30000', fundId: 'f1' },
  ]
  it('giữ nguyên khi hóa đơn mới ≥ tiền đã trả', () => {
    expect(carriedPayments(paid, toD('80000'))).toEqual([
      { method: 'CASH', amount: '50000' },
      { method: 'BANK_TRANSFER', amount: '30000', fundId: 'f1' },
    ])
  })
  it('hóa đơn giảm → cắt bớt từ khoản cuối, tổng = số mới', () => {
    expect(carriedPayments(paid, toD('60000'))).toEqual([
      { method: 'CASH', amount: '50000' },
      { method: 'BANK_TRANSFER', amount: '10000', fundId: 'f1' },
    ])
    expect(carriedPayments(paid, toD('20000'))).toEqual([{ method: 'CASH', amount: '20000' }])
    expect(carriedPayments(paid, toD('0'))).toEqual([])
  })
})

describe('yêu cầu mở hóa đơn từ trang quản lý', () => {
  it('đọc sua / chep một lần, bỏ mã lạ', () => {
    const store = new Map<string, string>()
    ;(globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    }
    const id = '01a2373f-07f6-7019-a679-e661b2e84c0a'
    keepOpenRequest(new URLSearchParams(`vao=x&cn=y&sua=${id}`))
    expect(takeOpenRequest()).toEqual({ kind: 'edit', id })
    expect(takeOpenRequest()).toBeNull()
    keepOpenRequest(new URLSearchParams(`chep=${id}`))
    expect(takeOpenRequest()).toEqual({ kind: 'copy', id })
    keepOpenRequest(new URLSearchParams('sua=<script>'))
    expect(takeOpenRequest()).toBeNull()
  })
})
