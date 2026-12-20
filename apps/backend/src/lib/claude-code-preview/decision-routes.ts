// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withRedis } from '@/lib/redis'

import type { PreviewWait, PreviewWaitKind } from './decision-waiter'

export type WaitAddress = Pick<PreviewWait, 'userId' | 'sessionId' | 'waitId'>
const localRoutes = new Map<string, WaitAddress>()
const refKey = (kind: PreviewWaitKind, ref: string) => `openab:request-route:${kind}:${ref}`

/** Mexerica: a decided or dropped wait keeps no route here; the Redis copy expires on its own. */
export function forgetLocalRoute(address: WaitAddress): void {
  for (const [key, route] of localRoutes)
    if (route.sessionId === address.sessionId && route.waitId === address.waitId)
      localRoutes.delete(key)
}

export async function storePreviewRoute(wait: PreviewWait) {
  if (wait.ref) {
    const address: WaitAddress = {
      userId: wait.userId,
      sessionId: wait.sessionId,
      waitId: wait.waitId,
    }
    const key = refKey(wait.kind, wait.ref)

    localRoutes.set(key, address)
    await withRedis((redis) => redis.set(key, JSON.stringify(address), 'EX', 6 * 60 * 60))
  }
}

export async function lookupPreviewRoute(kind: PreviewWaitKind, ref: string) {
  const key = refKey(kind, ref)
  const raw = await withRedis((redis) => redis.get(key))

  return raw ? (JSON.parse(raw) as WaitAddress) : localRoutes.get(key)
}

/** Reset routing metadata only. This cannot clear or change runtime state. */
export function resetLocalPreviewWaits(): void {
  localRoutes.clear()
}

/** Mexerica: how many routes this replica holds, for tests. */
export function localPreviewRouteCount(): number {
  return localRoutes.size
}
