import { describe, expect, it } from 'vitest'
import { toD } from '@kiot/domain-core'
import { applyFormula, computeLevels, dependentsOf, roundPrice } from '../src/modules/catalog/pricing'

describe('Công thức bảng giá (02 B2)', () => {
  it('làm tròn nửa lên theo bước', () => {
    expect(roundPrice(toD('22500'), 'THOUSAND').toString()).toBe('23000')
    expect(roundPrice(toD('22499.99'), 'THOUSAND').toString()).toBe('22000')
    expect(roundPrice(toD('1234.5'), 'UNIT').toString()).toBe('1235')
    expect(roundPrice(toD('1249'), 'HUNDRED').toString()).toBe('1200')
    expect(roundPrice(toD('15000'), 'TEN_THOUSAND').toString()).toBe('20000')
    expect(roundPrice(toD('1.23456'), 'NONE').toString()).toBe('1.2346')
  })
  it('± % / ± tiền, không âm', () => {
    expect(applyFormula(toD('25000'), 'PERCENT', toD('-10'), 'THOUSAND').toString()).toBe('23000')
    expect(applyFormula(toD('25000'), 'PERCENT', toD('15'), 'NONE').toString()).toBe('28750')
    expect(applyFormula(toD('25000'), 'AMOUNT', toD('-2000'), 'NONE').toString()).toBe('23000')
    expect(applyFormula(toD('1000'), 'AMOUNT', toD('-5000'), 'NONE').toString()).toBe('0')
    expect(applyFormula(toD('9999'), null, null, 'HUNDRED').toString()).toBe('10000')
  })
  it('cấp công thức: vòng lặp và quá 2 cấp bị chặn', () => {
    const n = (id: string, src: string | null, base: string | null = null) => ({
      id,
      name: id,
      baseSource: src as 'GENERAL' | 'PRICEBOOK' | null,
      basePriceBookId: base,
    })
    const ok = computeLevels([
      n('M', null),
      n('A', 'GENERAL'),
      n('B', 'PRICEBOOK', 'A'),
      n('X', 'PRICEBOOK', 'M'),
    ])
    expect(Object.fromEntries(ok)).toEqual({ M: 0, A: 1, B: 2, X: 1 })
    expect(() => computeLevels([n('A', 'PRICEBOOK', 'B'), n('B', 'PRICEBOOK', 'A')])).toThrow(/vòng lặp/)
    expect(() =>
      computeLevels([n('A', 'GENERAL'), n('B', 'PRICEBOOK', 'A'), n('C', 'PRICEBOOK', 'B')]),
    ).toThrow(/2 cấp/)
  })
  it('bảng phụ thuộc cần cập nhật (chỉ bảng tự cập nhật, gián tiếp, cấp thấp trước)', () => {
    const b = (id: string, src: string, base: string | null, auto = true) => ({
      id,
      name: id,
      baseSource: src as 'GENERAL' | 'PRICEBOOK',
      basePriceBookId: base,
      autoUpdate: auto,
    })
    const books = [
      b('A', 'GENERAL', null),
      b('B', 'PRICEBOOK', 'A'),
      b('C', 'GENERAL', null, false),
      b('D', 'PRICEBOOK', 'C'),
    ]
    expect(dependentsOf(books, 'GENERAL')).toEqual(['A', 'B'])
    expect(dependentsOf(books, 'C')).toEqual(['D'])
  })
})
