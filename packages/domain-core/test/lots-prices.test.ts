import { describe, expect, it } from 'vitest'
import { allocateLots, businessDate, GENERAL_PRICE_BOOK, pickPriceBook, type PriceBookMeta } from '../src'

const q = (r: { lotId: string | null; qty: { toString(): string } }[]) =>
  r.map((x) => [x.lotId, x.qty.toString()])

describe('allocateLots (QĐ-10)', () => {
  const bal = [
    { lotId: 'B', expiryDate: '2027-03-01', onHand: '30' },
    { lotId: 'A', expiryDate: '2026-12-01', onHand: '60' },
    { lotId: null, onHand: '40' },
  ]
  it('"Chưa có lô" trước: bán 50 → 40 chưa có lô + 10 lô A (02 B6 tiêu chí 2)', () => {
    expect(q(allocateLots(bal, '50'))).toEqual([
      [null, '40'],
      ['A', '10'],
    ])
  })
  it('FEFO: lô hạn gần (A) trước lô B', () => {
    expect(q(allocateLots(bal, '110'))).toEqual([
      [null, '40'],
      ['A', '60'],
      ['B', '10'],
    ])
  })
  it('thiếu → phần thiếu vào "Chưa có lô" (được âm)', () => {
    expect(q(allocateLots(bal, '140'))).toEqual([
      [null, '50'],
      ['A', '60'],
      ['B', '30'],
    ])
  })
})

describe('pickPriceBook (QĐ-07)', () => {
  const at = new Date('2026-11-29T03:00:00Z')
  const ctx = { branchId: 'CN1', userId: 'U1', customerGroupIds: ['VIP'], at }
  const books: PriceBookMeta[] = [
    { id: 'si', status: 'ACTIVE', scopes: [{ type: 'CUSTOMER_GROUP', id: 'DAILY' }] },
    { id: 'vip', status: 'ACTIVE', scopes: [{ type: 'CUSTOMER_GROUP', id: 'VIP' }] },
    { id: 'cn1', status: 'ACTIVE', scopes: [{ type: 'BRANCH', id: 'CN1' }] },
    { id: 'het-han', status: 'ACTIVE', endAt: '2026-11-01', scopes: [] },
    { id: 'chung-tu-chon', status: 'ACTIVE', scopes: [] },
  ]
  it('chọn tay thắng', () => expect(pickPriceBook({ ...ctx, manualId: 'cn1' }, books)).toBe('cn1'))
  it('bảng vừa dùng thắng bảng theo nhóm khách', () =>
    expect(pickPriceBook({ ...ctx, lastUsedId: 'chung-tu-chon' }, books)).toBe('chung-tu-chon'))
  it('bảng vừa dùng hết hạn → lùi về nhóm khách', () =>
    expect(pickPriceBook({ ...ctx, lastUsedId: 'het-han' }, books)).toBe('vip'))
  it('bảng vừa dùng không áp cho khách mới (nhóm Đại lý) → lùi', () =>
    expect(pickPriceBook({ ...ctx, lastUsedId: 'si' }, books)).toBe('vip'))
  it('không nhóm khách → bảng theo chi nhánh', () =>
    expect(pickPriceBook({ ...ctx, customerGroupIds: [] }, books)).toBe('cn1'))
  it('khách lẻ ở chi nhánh khác → Bảng giá chung (02 B2 tiêu chí 5)', () =>
    expect(pickPriceBook({ ...ctx, branchId: 'CN2', customerGroupIds: [], lastUsedId: 'si' }, books)).toBe(
      GENERAL_PRICE_BOOK,
    ))
})

describe('businessDate theo giờ Việt Nam', () => {
  it('23:30 giờ VN vẫn là ngày đó; 17:00Z = 00:00 ngày hôm sau', () => {
    expect(businessDate('2026-11-29T16:30:00Z')).toBe('2026-11-29')
    expect(businessDate('2026-11-29T17:00:00Z')).toBe('2026-11-30')
  })
})
