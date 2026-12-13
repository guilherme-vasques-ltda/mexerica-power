import { keyProofRoute } from '../../../../src/mexerica/connect-ai/catalog.ts'
import { compatibleModels } from '../../local-runtime/custom-provider-probe.ts'
import { PROVIDER_KEY_PATTERN } from '../compatible-connection.ts'
import { compatibleBaseUrl, compatibleHeaders } from '../compatible-provider-bridge.ts'
import { provedKeyFailure } from '../provider-key-proof.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'

type Result = {
  status: 'ok' | 'key' | 'unreached' | 'api' | 'unverified'
  models?: string[]
}

const refused = (response: Response) => response.status === 401 || response.status === 403

async function catalog(
  action: 'list' | 'key',
  url: string,
  protocol: CompatibleProtocol,
  key: string,
  signal: AbortSignal,
): Promise<Result> {
  const headers = compatibleHeaders(protocol, key)
  const response = await fetch(url, { headers, signal, redirect: 'manual' })

  if (response.status !== 200) {
    void response.body?.cancel().catch(() => undefined)

    return { status: refused(response) ? 'key' : 'api' }
  }
  const listed = await compatibleModels(response, key).catch(() => null)

  if (signal.aborted) return { status: 'unreached' }
  if (!listed) return { status: 'api' }
  if (action === 'list') return { status: 'ok', models: [...listed.ids].slice(0, 1000) }

  // An anonymous reader must be refused for a successful GET to prove the key.
  const anonymous = new Headers(headers)

  anonymous.delete('authorization')
  anonymous.delete('x-api-key')
  const check = await fetch(url, { headers: anonymous, signal, redirect: 'manual' })

  void check.body?.cancel().catch(() => undefined)
  if (refused(check)) return { status: 'ok' }

  return { status: check.ok ? 'unverified' : 'api' }
}

export async function providerChecks(
  action: 'list' | 'key',
  input: { baseUrl: string; protocol: CompatibleProtocol; apiKey: string },
  signal: AbortSignal,
): Promise<Result> {
  const { protocol, apiKey } = input

  if (typeof apiKey !== 'string' || !PROVIDER_KEY_PATTERN.test(apiKey)) return { status: 'key' }
  let baseUrl: string

  try {
    baseUrl = compatibleBaseUrl(input.baseUrl)
  } catch {
    return { status: 'api' }
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(10_000)])

  try {
    if (action === 'key' && keyProofRoute(baseUrl)) {
      const proof = await provedKeyFailure(baseUrl, protocol, apiKey, (url, init) =>
        fetch(url, { ...init, signal: deadline }),
      )

      if (!proof) return { status: 'ok' }

      return { status: proof.failure?.reason ?? 'unreached' }
    }

    return await catalog(action, baseUrl + '/models', protocol, apiKey, deadline)
  } catch {
    return { status: 'unreached' }
  }
}
