import { describe, expect, it } from 'vitest'
import { sheetNumber } from '../src'

describe('sheetNumber — đọc số từ ô Excel (CR-044, T5)', () => {
  it('ô kiểu số giữ nguyên phần lẻ', () => {
    expect(sheetNumber(8000.5)).toBe('8000.5')
    expect(sheetNumber(1.5)).toBe('1.5')
    expect(sheetNumber(1.234)).toBe('1.234')
    expect(sheetNumber(25000)).toBe('25000')
    expect(sheetNumber({ formula: 'A1*2', result: 2.25 })).toBe('2.25')
  })
  it('ô chữ kiểu Việt Nam', () => {
    expect(sheetNumber('25.000')).toBe('25000')
    expect(sheetNumber('1.234.567')).toBe('1234567')
    expect(sheetNumber('1.234,5')).toBe('1234.5')
    expect(sheetNumber('0,335')).toBe('0.335')
    expect(sheetNumber(' 12 000 ')).toBe('12000')
    expect(sheetNumber('8000.5')).toBe('8000.5')
    expect(sheetNumber('-5')).toBe('-5')
  })
  it('ô trống → null; chữ lạ trả nguyên để nơi gọi báo lỗi', () => {
    expect(sheetNumber(null)).toBeNull()
    expect(sheetNumber('')).toBeNull()
    expect(sheetNumber('  ')).toBeNull()
    expect(sheetNumber('abc')).toBe('abc')
  })
})
