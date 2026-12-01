// @vitest-environment jsdom
/** domain-core chạy được trong môi trường trình duyệt (POS offline). */
import { expect, it } from 'vitest'
import { businessDate, computeDocument, pickPriceBook, GENERAL_PRICE_BOOK } from '../src'

it('tính giỏ hàng trong trình duyệt (jsdom) ra đúng số', () => {
  expect(typeof window).toBe('object')
  const d = computeDocument(
    [
      { qty: '0.335', unitPrice: '10005' },
      { qty: '2', unitPrice: '5000' },
    ],
    { docDiscount: '1000' },
  )
  expect(d.grossTotal.toString()).toBe('12352')
  expect(businessDate('2026-11-29T18:30:00Z')).toBe('2026-11-30')
  expect(pickPriceBook({ branchId: 'b', userId: 'u', customerGroupIds: [], at: new Date() }, [])).toBe(
    GENERAL_PRICE_BOOK,
  )
})
