import { describe, expect, it } from 'vitest'
import {
  buildOfflineBackup,
  chunkOfflineBackup,
  offlineBackupFileName,
  parseOfflineBackup,
} from '../src/offline-backup'

const inv = (seq: number, dev = 'M01') => ({
  clientUuid: `u${seq}`,
  deviceSeq: seq,
  code: `HDO-${dev}-${String(seq).padStart(6, '0')}`,
})

describe('File dự phòng hóa đơn chờ gửi (TM1)', () => {
  it('tạo → đọc lại giữ nguyên, xếp theo số thứ tự máy', () => {
    const b = buildOfflineBackup({
      deviceId: 'd1',
      deviceCode: 'M01',
      branchId: 'b1',
      items: [inv(3), inv(1), inv(2)],
      now: new Date('2026-12-05T08:09:10.123Z'),
    })
    expect(b.items.map((x) => x.deviceSeq)).toEqual([1, 2, 3])
    expect(offlineBackupFileName(b)).toBe('hoa-don-cho-M01-20261205-080910.json')
    const r = parseOfflineBackup(JSON.stringify(b))
    expect(r).toEqual(b)
  })

  it('từ chối file lạ / phiên bản mới hơn / hóa đơn máy khác', () => {
    expect(() => parseOfflineBackup('xin chào')).toThrow(/không đúng định dạng/)
    expect(() => parseOfflineBackup('{"kind":"khac"}')).toThrow(/Không phải file dự phòng/)
    const b = buildOfflineBackup({ deviceId: 'd1', deviceCode: 'M01', branchId: null, items: [inv(1)] })
    expect(() => parseOfflineBackup(JSON.stringify({ ...b, version: 99 }))).toThrow(/phiên bản mới hơn/)
    expect(() => parseOfflineBackup(JSON.stringify({ ...b, items: [inv(2, 'M02')] }))).toThrow(
      /không thuộc máy M01/,
    )
    expect(() => parseOfflineBackup(JSON.stringify({ ...b, deviceId: 1 }))).toThrow(/thiếu thông tin máy/)
  })

  it('chia lô 50 hóa đơn', () => {
    const items = Array.from({ length: 120 }, (_, i) => i)
    expect(chunkOfflineBackup(items).map((c) => c.length)).toEqual([50, 50, 20])
    expect(chunkOfflineBackup([])).toEqual([])
  })
})
