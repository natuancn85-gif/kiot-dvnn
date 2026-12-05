/**
 * Gửi outbox (12 §2.2, hợp đồng mục 7): sự kiện ghi trong CÙNG giao dịch ghi sổ; tiến trình nền đọc
 * bản ghi ĐÃ COMMIT rồi đẩy sang hàng đợi (BullMQ). Lỗi → thử lại, giãn cách tăng dần.
 * Gửi "ít nhất một lần": bên nhận phải chịu được nhận trùng (dùng event id / dedupeKey làm khóa chống trùng).
 */
import type pg from 'pg'
import type { Queue } from 'bullmq'

export interface OutboxMessage {
  id: string
  type: string
  payload: Record<string, unknown>
  dedupeKey: string | null
  attempts: number
}

export interface OutboxSink {
  send(m: OutboxMessage): Promise<void>
}

/** Đẩy sang BullMQ. jobId = id outbox → BullMQ tự bỏ job trùng nếu cùng 1 sự kiện bị đẩy 2 lần. */
export class BullMqOutboxSink implements OutboxSink {
  constructor(private readonly queue: Queue) {}
  async send(m: OutboxMessage): Promise<void> {
    await this.queue.add(
      m.type,
      { eventId: m.id, type: m.type, payload: m.payload, dedupeKey: m.dedupeKey },
      {
        jobId: `outbox-${m.id}`,
        removeOnComplete: 1000,
        removeOnFail: 5000,
        attempts: 5,
        backoff: { type: 'exponential', delay: 1000 },
      },
    )
  }
}

/**
 * TM2 — gửi thẳng tới bên nhận trong cùng tiến trình (không cần Redis): bản 1 cửa hàng chạy trên máy Windows.
 * Lỗi ở bên nhận → ném ra → bộ gửi ghi lỗi + thử lại giãn cách như BullMQ.
 */
export class DirectOutboxSink implements OutboxSink {
  constructor(
    private readonly deliver: (e: {
      eventId: string
      type: string
      payload: Record<string, unknown>
      dedupeKey: string | null
    }) => Promise<unknown>,
  ) {}
  async send(m: OutboxMessage): Promise<void> {
    await this.deliver({ eventId: m.id, type: m.type, payload: m.payload, dedupeKey: m.dedupeKey })
  }
}

export interface OutboxDispatcherOptions {
  pool: pg.Pool
  sink: OutboxSink
  batchSize?: number
  /** Giây chờ trước lần thử lại thứ n = base × 2^(n−1), tối đa 1 giờ. */
  backoffBaseSeconds?: number
  maxAttempts?: number
}

export class OutboxDispatcher {
  private timer: ReturnType<typeof setTimeout> | undefined
  private running = false

  constructor(private readonly o: OutboxDispatcherOptions) {}

  /** Gửi 1 lô. Nhiều tiến trình chạy song song an toàn nhờ FOR UPDATE SKIP LOCKED. Trả về số sự kiện đã gửi. */
  async runOnce(): Promise<{ sent: number; failed: number }> {
    const c = await this.o.pool.connect()
    let sent = 0
    let failed = 0
    try {
      await c.query('BEGIN')
      const r = await c.query<{
        id: string
        event_type: string
        payload: Record<string, unknown>
        dedupe_key: string | null
        attempts: number
      }>(
        `SELECT id::text, event_type, payload, dedupe_key, attempts FROM outbox_events
         WHERE sent_at IS NULL AND available_at <= now() AND attempts < $2
         ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`,
        [this.o.batchSize ?? 100, this.o.maxAttempts ?? 20],
      )
      for (const e of r.rows) {
        try {
          await this.o.sink.send({
            id: e.id,
            type: e.event_type,
            payload: e.payload,
            dedupeKey: e.dedupe_key,
            attempts: e.attempts,
          })
          await c.query(
            `UPDATE outbox_events SET sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1`,
            [e.id],
          )
          sent++
        } catch (err) {
          failed++
          await c.query(
            `UPDATE outbox_events SET attempts = attempts + 1, last_error = $2,
               available_at = now() + make_interval(secs => LEAST(3600, $3 * power(2, attempts)))
             WHERE id = $1`,
            [e.id, String((err as Error).message ?? err).slice(0, 1000), this.o.backoffBaseSeconds ?? 5],
          )
        }
      }
      await c.query('COMMIT')
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      c.release()
    }
    return { sent, failed }
  }

  start(intervalMs = 1000): void {
    if (this.running) return
    this.running = true
    const tick = async () => {
      if (!this.running) return
      try {
        const { sent } = await this.runOnce()
        this.timer = setTimeout(tick, sent ? 0 : intervalMs)
      } catch (e) {
        console.warn('[outbox] lỗi:', (e as Error).message)
        this.timer = setTimeout(tick, intervalMs)
      }
    }
    void tick()
  }

  stop(): void {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
  }
}
