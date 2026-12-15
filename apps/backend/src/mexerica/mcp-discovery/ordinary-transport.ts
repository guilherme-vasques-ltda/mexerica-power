import { AppError } from '@/lib/errors'
import { pinnedRequest, resolvePublicTarget } from '@/lib/net/safe-outbound'

import type { pinnedFetch } from '@/lib/net/safe-outbound'

const dependencies = { resolve: resolvePublicTarget, request: pinnedRequest }

export async function forwardOrdinaryMcp(
  raw: string,
  init: NonNullable<Parameters<typeof pinnedFetch>[1]>,
  authorize: () => Promise<boolean>,
  deps = dependencies,
) {
  const url = new URL(raw)
  const headers = new Headers(init.headers)
  const body = init.body ?? undefined
  const method = init.method ?? 'GET'

  headers.set('accept-encoding', 'identity')
  const target = await deps.resolve(raw)

  if (init.signal?.aborted || !(await authorize()) || init.signal?.aborted)
    throw new AppError(403, 'connection_policy_denied', 'MCP approval is no longer current.')

  return deps.request({ url, target, headers, body, method, signal: init.signal })
}
