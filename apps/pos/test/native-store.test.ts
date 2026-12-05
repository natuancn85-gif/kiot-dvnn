// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, getMeta, setMeta } from '../src/db'
import { enqueue } from '../src/offline'
import { QUEUE_BACKUP_KEY, UNSENT_KEY, backupQueue, restoreQueue } from '../src/native-store'

/** Giả bộ nhớ riêng của app (Capacitor Preferences). */
const store = new Map<string, string>()
const g = globalThis as { Capacitor?: unknown }

beforeEach(async () => {
  store.clear()
  g.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Preferences: {
        get: async ({ key }: { key: string }) => ({ value: store.get(key) ?? null }),
        set: async ({ key, value }: { key: string; value: string }) => void store.set(key, value),
      },
    },
  }
  await Promise.all([db.queue.clear(), db.meta.clear()])
})
afterEach(() => {
  delete g.Capacitor
  localStorage.clear()
})

const inv = (n: number) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  code: `HDO-M1-00000${n}`,
  deviceSeq: n,
  body: { clientUuid: `00000000-0000-4000-8000-00000000000${n}` },
})

describe('Giữ chắc hóa đơn offline trong app điện thoại (CR-052)', () => {
  it('bán offline → chép ngay hóa đơn chưa gửi + số thứ tự máy ra bộ nhớ riêng của app', async () => {
    await setMeta('deviceSeq', '2')
    await enqueue(inv(1))
    await enqueue(inv(2))
    const b = JSON.parse(store.get(QUEUE_BACKUP_KEY)!) as { seq: string; items: { code: string }[] }
    expect(b.seq).toBe('2')
    expect(b.items.map((x) => x.code).sort()).toEqual(['HDO-M1-000001', 'HDO-M1-000002'])
    expect(localStorage.getItem(UNSENT_KEY)).toBe('2')
  })

  it('hóa đơn đã gửi xong → bỏ khỏi bản sao', async () => {
    await enqueue(inv(1))
    await enqueue(inv(2))
    await db.queue.update(inv(1).id, { status: 'SENT' })
    await backupQueue()
    const b = JSON.parse(store.get(QUEUE_BACKUP_KEY)!) as { items: { code: string }[] }
    expect(b.items.map((x) => x.code)).toEqual(['HDO-M1-000002'])
    expect(localStorage.getItem(UNSENT_KEY)).toBe('1')
  })

  it('IndexedDB bị xóa → mở app khôi phục hóa đơn chưa gửi, số thứ tự máy không lùi', async () => {
    await setMeta('deviceSeq', '7')
    await enqueue(inv(1))
    await Promise.all([db.queue.clear(), db.meta.clear()])
    expect(await restoreQueue()).toBe(1)
    expect((await db.queue.get(inv(1).id))?.status).toBe('PENDING')
    expect(await getMeta('deviceSeq')).toBe('7')
    // mở lại lần nữa: không chép trùng
    expect(await restoreQueue()).toBe(0)
  })

  it('trình duyệt thường: không dùng bộ nhớ app', async () => {
    delete g.Capacitor
    await enqueue(inv(1))
    expect(store.size).toBe(0)
    expect(await restoreQueue()).toBe(0)
    expect(localStorage.getItem(UNSENT_KEY)).toBe('1')
  })
})
