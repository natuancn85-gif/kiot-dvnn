import { describe, expect, it } from 'vitest'
import { boDau, hangKhop, tuKhoa } from '../src/search'

const sua = { code: 'SP001', name: 'Sữa tươi Vinamilk 180ml', barcodes: ['8934673000012'] }
const banh = { code: 'BQ200', name: 'Bánh quy bơ Đan Mạch 200g' }

describe('H13 — tìm hàng như KiotViet', () => {
  it('bỏ dấu, chữ thường, tách từ', () => {
    expect(boDau('Bánh Quy BƠ Đặc Biệt')).toBe('banh quy bo dac biet')
    expect(tuKhoa('  sua  TUOI sua ')).toEqual(['sua', 'tuoi'])
  })

  it('không dấu, nhiều từ, thứ tự nào cũng được', () => {
    expect(hangKhop(sua, 'sua tuoi')).not.toBeNull()
    expect(hangKhop(sua, 'vinamilk sua')).not.toBeNull()
    expect(hangKhop(sua, 'SỮA 180')).not.toBeNull()
    expect(hangKhop(sua, 'sua chua')).toBeNull()
    expect(hangKhop(banh, 'banh bo')).not.toBeNull()
  })

  it('xếp hạng: đúng mã / mã vạch → mã bắt đầu → tên bắt đầu → từ đầu + đầu từ → tên chứa cụm → đầu từ → còn lại', () => {
    expect(hangKhop(sua, 'sp001')).toBe(0)
    expect(hangKhop(sua, '8934673000012')).toBe(0)
    expect(hangKhop(sua, 'SP0')).toBe(1)
    expect(hangKhop(sua, 'sua tuoi')).toBe(2)
    expect(hangKhop(sua, 'sua vina')).toBe(3)
    expect(hangKhop(sua, 'tuoi vina')).toBe(4)
    expect(hangKhop(sua, 'vina tuoi')).toBe(5)
    expect(hangKhop(sua, 'ilk ua')).toBe(6)
  })
})
