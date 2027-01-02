import { AsyncLocalStorage } from 'node:async_hooks'

import { pinnedFetch } from '@/lib/net/safe-outbound'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { forwardOrdinaryMcp } from './ordinary-transport'

type Guard = { serverId: string; check: () => Promise<boolean>; bodyDigest?: string }
const scopes = new AsyncLocalStorage<Guard>()

export function withCatalogForward<T>(guard: Guard, run: () => T): T {
  return scopes.run(guard, run)
}

export function withOrdinaryCatalogForward<T>(
  serverId: string,
  raw: string,
  check: Guard['check'],
  run: () => T,
) {
  return withCatalogForward({ serverId, bodyDigest: sha256Hex(raw), check }, run)
}

export async function catalogForwardAllowed(serverId: string, body?: Uint8Array) {
  const guard = scopes.getStore()

  if (!guard) return true
  if (guard.serverId !== serverId) return false
  if (guard.bodyDigest) return body !== undefined && sha256Hex(body) === guard.bodyDigest

  return guard.check()
}

export function isOrdinaryCatalogForward() {
  return Boolean(scopes.getStore()?.bodyDigest)
}

/** The fetch for a send. `last` runs after every other wait, right before the request leaves. */
export function catalogFetch(
  fallback: typeof pinnedFetch,
  ordinaryTransport?: Parameters<typeof forwardOrdinaryMcp>[3],
  last: () => Promise<void> = () => Promise.resolve(),
): typeof pinnedFetch {
  const guard = scopes.getStore()
  const check = guard?.bodyDigest ? guard.check : () => Promise.resolve(true)

  if (guard?.bodyDigest || fallback === pinnedFetch)
    return (url, init) =>
      forwardOrdinaryMcp(
        url,
        init ?? {},
        async () => {
          if (!(await check())) return false
          await last()

          return true
        },
        ordinaryTransport,
      )

  return async (url, init) => {
    await last()

    return fallback(url, init)
  }
}
