import { describe, expect, it } from 'vitest'
import { moTaThaoTac, thayDoi } from './audit-text'

describe('KV-073 — lịch sử thao tác thành câu', () => {
  it('sửa: liệt kê trường đổi, bỏ trường kỹ thuật', () => {
    expect(
      moTaThaoTac({
        action: 'UPDATE',
        entityType: 'customer',
        entityCode: 'KH001',
        before: { name: 'An', phone: '0901', updatedAt: '1' },
        after: { name: 'An Bình', phone: '0901', updatedAt: '2' },
      }),
    ).toBe('Sửa khách hàng KH001 (An Bình): Tên: An → An Bình')
  })

  it('thêm / đăng nhập: câu ngắn', () => {
    expect(
      moTaThaoTac({
        action: 'CREATE',
        entityType: 'product',
        entityCode: 'SP1',
        before: null,
        after: { name: 'Sữa' },
      }),
    ).toBe('Thêm hàng hóa SP1 (Sữa)')
    expect(
      moTaThaoTac({ action: 'LOGIN', entityType: 'user', entityCode: 'admin', before: null, after: null }),
    ).toBe('Đăng nhập')
  })

  it('giới hạn số thay đổi', () => {
    const b = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`f${i}`, i]))
    const a = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`f${i}`, i + 1]))
    const r = thayDoi(b, a, 3)
    expect(r).toHaveLength(4)
    expect(r[3]).toBe('… và 6 mục khác')
    expect(thayDoi({ x: null }, { x: true })).toEqual(['x: (trống) → có'])
  })

  it('CR-040: phân quyền theo chi nhánh thành câu', () => {
    expect(
      moTaThaoTac({
        action: 'PERMISSION',
        entityType: 'user',
        entityCode: 'lan',
        before: [
          { branchId: 'b1', branchName: 'CN 1' },
          { branchId: 'b2', branchName: 'CN 2' },
        ],
        after: {
          branchRoles: [
            {
              branchId: 'b1',
              branchName: 'CN 1',
              roleName: 'Thu ngân',
              overrides: [
                { key: 'a', granted: true },
                { key: 'b', granted: true },
                { key: 'c', granted: false },
              ],
            },
          ],
        },
      }),
    ).toBe('Phân quyền người dùng lan: CN 1: Thu ngân (+2 / −1 quyền riêng); CN 2: bỏ')
    expect(
      moTaThaoTac({
        action: 'LOGOUT',
        entityType: 'user_session',
        entityCode: null,
        before: null,
        after: { sessions: 3, all: true },
      }),
    ).toBe('Đăng xuất người dùng khỏi mọi thiết bị (3)')
  })
})
