/**
 * Chạy outbox trong tiến trình API khi bật OUTBOX_WORKER=1:
 * OutboxDispatcher đọc outbox_events đã commit → BullMQ (hàng đợi "outbox") → Worker gọi EventBus.
 * TM2: không có REDIS_URL (bản 1 cửa hàng trên máy Windows) → gửi thẳng EventBus trong cùng tiến trình (DirectOutboxSink).
 * Triển khai thật (S21) có thể chạy tiến trình worker riêng với cùng lớp này.
 */
import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common'
import { Queue, Worker } from 'bullmq'
import { BullMqOutboxSink, DirectOutboxSink, OutboxDispatcher } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../../db.provider'
import { type DeliveredEvent, EventBus } from './event-bus'

export const OUTBOX_QUEUE = 'outbox'

function redisConnection(url: string) {
  const u = new URL(url)
  return {
    host: u.hostname,
    port: u.port ? Number.parseInt(u.port, 10) : 6379,
    password: u.password || undefined,
    db: u.pathname.length > 1 ? Number.parseInt(u.pathname.slice(1), 10) : 0,
    maxRetriesPerRequest: null,
  }
}

@Injectable()
export class OutboxRuntime implements OnApplicationBootstrap, OnApplicationShutdown {
  private dispatcher?: OutboxDispatcher
  private queue?: Queue
  private worker?: Worker

  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly bus: EventBus,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.OUTBOX_WORKER !== '1') return
    if (process.env.REDIS_URL) this.start(process.env.REDIS_URL, process.env.OUTBOX_QUEUE ?? OUTBOX_QUEUE)
    else this.startDirect()
  }

  /** TM2: không Redis — gửi thẳng EventBus (bên nhận chịu được nhận trùng như khi qua BullMQ). */
  startDirect(intervalMs = 500): void {
    this.dispatcher = new OutboxDispatcher({
      pool: this.pool,
      sink: new DirectOutboxSink((e) => this.bus.dispatch(e)),
    })
    this.dispatcher.start(intervalMs)
  }

  start(redisUrl: string, queueName = OUTBOX_QUEUE, intervalMs = 500): void {
    const connection = redisConnection(redisUrl)
    this.queue = new Queue(queueName, { connection })
    this.worker = new Worker(queueName, async (job) => this.bus.dispatch(job.data as DeliveredEvent), {
      connection,
    })
    this.dispatcher = new OutboxDispatcher({ pool: this.pool, sink: new BullMqOutboxSink(this.queue) })
    this.dispatcher.start(intervalMs)
  }

  async onApplicationShutdown(): Promise<void> {
    this.dispatcher?.stop()
    await this.worker?.close()
    await this.queue?.close()
  }
}
