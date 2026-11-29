/** Outbox → BullMQ: cùng 1 sự kiện bị đẩy 2 lần chỉ thành 1 job (bên nhận vẫn phải chịu trùng). */
import { Queue } from 'bullmq'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { stopTestRedis, testRedisUrl } from '@kiot/test-kit'
import { BullMqOutboxSink } from '../src'

let queue: Queue
beforeAll(async () => {
  const url = new URL(await testRedisUrl())
  queue = new Queue(`outbox-test-${Date.now()}`, {
    connection: { host: url.hostname, port: Number.parseInt(url.port || '6379', 10) },
  })
}, 120_000)
afterAll(async () => {
  await queue?.obliterate({ force: true })
  await queue?.close()
  await stopTestRedis()
})

it('gửi lại cùng id outbox không tạo job trùng', async () => {
  const sink = new BullMqOutboxSink(queue)
  const m = { id: '42', type: 'document.posted', payload: { docId: 'x' }, dedupeKey: 'k', attempts: 0 }
  await sink.send(m)
  await sink.send(m)
  expect((await queue.getJobCounts('waiting')).waiting).toBe(1)
  const [job] = await queue.getJobs(['waiting'])
  expect(job!.id).toBe('outbox-42')
  expect(job!.data).toEqual({
    eventId: '42',
    type: 'document.posted',
    payload: { docId: 'x' },
    dedupeKey: 'k',
  })
})
