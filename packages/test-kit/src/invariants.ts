/**
 * Bộ kiểm bất biến cho test (12 §8): gọi sau mỗi kịch bản tích hợp.
 * Dùng chung registry của posting-engine; module sau đăng ký thêm bất biến của mình.
 */
import { type InvariantRegistry, type Queryable, defaultInvariants } from '@kiot/posting-engine'
import { docInvariants } from './doc-invariants'

/** Bất biến của bộ ghi sổ + bất biến "chứng từ ↔ sổ" của các module. */
export const allInvariants = (): InvariantRegistry => {
  const r = defaultInvariants()
  for (const c of docInvariants) r.register(c)
  return r
}

export async function assertInvariants(
  db: Queryable,
  registry: InvariantRegistry = allInvariants(),
): Promise<void> {
  const problems = await registry.runAll(db)
  if (problems.length)
    throw new Error(
      `Bất biến bị vi phạm (${problems.length}):\n` +
        problems
          .slice(0, 20)
          .map((p) => `  [${p.invariant}] ${p.message} ${JSON.stringify(p.details)}`)
          .join('\n'),
    )
}
