// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A provider whose model list answers anyone (OpenRouter) proves a key on a route of its own,
// which the Connect your AI catalog names; Test connection asks it before listing models.

import {
  connectAiProviderFor,
  keyProofRoute,
  keyProofUrl,
  withoutTrailingSlash,
} from '../../../src/mexerica/connect-ai/catalog.ts'

import { compatibleHeaders } from './compatible-provider-bridge.ts'

import type { CompatibleProtocol } from '../../../src/mexerica/compatible-provider-types.ts'

export { connectAiProviderFor, withoutTrailingSlash }

/** Why the key failed, none when nothing answered; undefined when it was proved or needs none. */
export async function provedKeyFailure(
  baseUrl: string,
  protocol: CompatibleProtocol,
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ failure?: { reason: 'key' | 'api'; request: string } } | undefined> {
  const route = keyProofRoute(baseUrl)
  const url = keyProofUrl(baseUrl)

  if (!route || !url) return
  const ask = async (headers: Record<string, string>) => {
    const response = await fetchImpl(url, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null)

    void response?.body?.cancel().catch(() => {})

    return response?.status
  }
  const headers = compatibleHeaders(protocol, key)
  const status = await ask(headers)
  const request = `GET ${route} → ${String(status)}`
  const refused = (code?: number) => code === 401 || code === 403
  const anonymousHeaders = () => {
    const anonymous = { ...headers }

    delete anonymous.authorization
    delete anonymous['x-api-key']

    return anonymous
  }

  if (status === undefined) return {}
  const provider = connectAiProviderFor(baseUrl)

  if (status === 403 && provider?.keyProofScoped) {
    // A key restricted to Token Pass gets 403 where a wrong key and no key get 401: only that difference proves it.
    if ((await ask(anonymousHeaders())) === 401) return

    return { failure: { reason: 'api', request } }
  }
  if (refused(status)) return { failure: { reason: 'key', request } }
  if (status === 404 && provider?.keyProofMissing) {
    // The route names nothing: a 404 proves the key only while the same request without it is refused.
    if (refused(await ask(anonymousHeaders()))) return

    return { failure: { reason: 'api', request } }
  }
  if (status < 200 || status > 299) return { failure: { reason: 'api', request } }
}
