/**
 * Bộ kiểm bất biến cho test (12 §8): gọi sau mỗi kịch bản tích hợp.
 * Dùng chung registry của posting-engine; module sau đăng ký thêm bất biến của mình.
 */
import { type InvariantRegistry, type Queryable, defaultInvariants } from '@kiot/posting-engine'

export async function assertInvariants(
  db: Queryable,
  registry: InvariantRegistry = defaultInvariants(),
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
