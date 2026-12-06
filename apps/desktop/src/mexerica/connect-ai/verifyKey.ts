import { api } from '../../api'

import { chosenModels } from './catalog'

import type { ConnectAiProvider } from './catalog'
import type { CustomProviderCheck, CustomProviderInput } from '../../api'
import type { CompatibleProtocol } from '../compatible-provider-types'

export type Status =
  | { kind: 'idle' | 'checking' | 'key' | 'unreached' | 'api' | 'nomodels' }
  | { kind: 'ok'; count: number }

const OTHER_PROTOCOLS: CompatibleProtocol[] = ['openai-chat', 'anthropic-messages']

export const hostOf = (url: string) => URL.parse(url.trim())?.hostname ?? ''

/** A refused check is about the key only when it says so; any other failure is not the key's. */
const statusOf = (check: CustomProviderCheck | Error): Status => {
  if (check instanceof Error)
    return { kind: check.message.includes('API key') ? 'key' : 'unreached' }
  if (!check.reached) return { kind: 'unreached' }

  return check.failure ? { kind: check.failure.reason } : { kind: 'idle' }
}

/** The proof of the key a model list open to anyone cannot give (OpenRouter's /key). */
async function proofOf(
  baseUrl: string,
  protocol: CompatibleProtocol,
  key: string,
): Promise<Status> {
  const proof = await window.api.mexericaConnectAiProveKey(baseUrl, protocol, key).catch(() => null)

  if (proof === null) return { kind: 'api' }
  if (!proof) return { kind: 'idle' }

  return proof.failure ? { kind: proof.failure.reason } : { kind: 'unreached' }
}

/**
 * Tests the key where the card points, in each shape the card allows, and gives the provider
 * to save once one answers. A refusal of the key wins over the rest. Only a request is made:
 * nothing is saved and no runtime is read.
 */
export async function verify(
  entry: ConnectAiProvider | undefined,
  url: string,
  model: string,
  key: string,
): Promise<{ status: Status; value?: CustomProviderInput }> {
  const baseUrl = entry?.baseUrl ?? url.trim()
  const name = entry?.name ?? hostOf(url)
  const protocols = entry ? [entry.protocol] : OTHER_PROTOCOLS
  let failed: Status | undefined

  for (const protocol of protocols) {
    const check: CustomProviderCheck | Error = await api
      .localRuntimeCheckCustomProvider('opencode', {
        baseUrl,
        models: model ? [model] : [],
        type: protocol,
        name,
        apiKey: key,
      })
      .catch((cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))))
    let status = statusOf(check)

    if (status.kind === 'idle' && entry?.keyProof) status = await proofOf(baseUrl, protocol, key)
    if (status.kind !== 'idle') {
      if (!failed || status.kind === 'key') failed = status
      continue
    }
    const listed = !(check instanceof Error) && check.reached ? check.modelIds : undefined
    const models = model ? [model] : chosenModels(entry?.models ?? [], listed)

    if (!models.length) return { status: { kind: 'nomodels' } }

    return {
      status: { kind: 'ok', count: models.length },
      value: { baseUrl, models, type: protocol, name, apiKey: key },
    }
  }

  return { status: failed ?? { kind: 'api' } }
}
