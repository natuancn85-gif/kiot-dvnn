/**
 * Việc cần làm khi tạo chi nhánh, do module khác đăng ký (cùng giao dịch tạo chi nhánh).
 * Vd. cashbook (S08) tạo quỹ tiền mặt của chi nhánh. platform không ghi bảng của module khác.
 */
import { Injectable } from '@nestjs/common'
import type { DbClient } from '../../../db.provider'

export interface CreatedBranch {
  id: string
  code: string
  name: string
  defaultWarehouseId: string
}
export type BranchCreatedHook = (tx: DbClient, branch: CreatedBranch, actorId: string) => Promise<void>

@Injectable()
export class BranchHooks {
  private readonly created: { name: string; fn: BranchCreatedHook }[] = []

  onCreated(name: string, fn: BranchCreatedHook): void {
    if (!this.created.some((h) => h.name === name)) this.created.push({ name, fn })
  }

  async runCreated(tx: DbClient, b: CreatedBranch, actorId: string): Promise<void> {
    for (const h of this.created) await h.fn(tx, b, actorId)
  }
}
