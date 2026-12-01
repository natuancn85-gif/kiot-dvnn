/**
 * Redis cho test tích hợp: REDIS_URL (CI / máy dev) hoặc Testcontainers (cần Docker).
 */
let container: { stop(): Promise<unknown>; getConnectionUrl(): string } | undefined

export async function testRedisUrl(): Promise<string> {
  if (process.env.REDIS_URL) return process.env.REDIS_URL
  if (!container) {
    const { RedisContainer } = await import('@testcontainers/redis')
    container = await new RedisContainer('redis:7').start()
  }
  return container.getConnectionUrl()
}

export async function stopTestRedis(): Promise<void> {
  await container?.stop()
  container = undefined
}
