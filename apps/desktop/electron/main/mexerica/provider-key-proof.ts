// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A provider whose model list answers anyone (OpenRouter) proves a key on a route of its own,
// which the Connect your AI catalog names; Test connection asks it before listing models.

import { keyProofRoute, withoutTrailingSlash } from '../../../src/mexerica/connect-ai/catalog.ts'

import { compatibleHeaders } from './compatible-provider-bridge.ts'

import type { CompatibleProtocol } from '../../../src/mexerica/compatible-provider-types.ts'

/** Why the key failed, none when nothing answered; undefined when it was proved or needs none. */
export async function provedKeyFailure(
  baseUrl: string,
  protocol: CompatibleProtocol,
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ failure?: { reason: 'key' | 'api'; request: string } } | undefined> {
  const route = keyProofRoute(baseUrl)

  if (!route) return
  const response = await fetchImpl(withoutTrailingSlash(baseUrl) + route, {
    headers: compatibleHeaders(protocol, key),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null)

  const request = `GET ${route} → ${String(response?.status)}`

  if (!response) return {}
  void response.body?.cancel().catch(() => {})
  if (response.status === 401 || response.status === 403)
    return { failure: { reason: 'key', request } }
  if (!response.ok) return { failure: { reason: 'api', request } }
}
