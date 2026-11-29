/**
 * Bên nhận sự kiện outbox (hợp đồng mục 7). Module đăng ký handler theo loại sự kiện; worker BullMQ
 * (OutboxRuntime) gọi dispatch. Gửi "ít nhất một lần" → handler phải chống trùng theo eventId.
 */
import { Injectable } from '@nestjs/common'
import type { EventType } from '@kiot/contracts'

export interface DeliveredEvent {
  eventId: string
  type: string
  payload: Record<string, unknown>
  dedupeKey: string | null
}
export type EventHandler = (e: DeliveredEvent) => Promise<void>

@Injectable()
export class EventBus {
  private readonly handlers = new Map<string, { name: string; fn: EventHandler }[]>()

  on(type: EventType, name: string, fn: EventHandler): void {
    const list = this.handlers.get(type) ?? []
    if (!list.some((h) => h.name === name)) list.push({ name, fn })
    this.handlers.set(type, list)
  }

  async dispatch(e: DeliveredEvent): Promise<void> {
    for (const h of this.handlers.get(e.type) ?? []) await h.fn(e)
  }
}
