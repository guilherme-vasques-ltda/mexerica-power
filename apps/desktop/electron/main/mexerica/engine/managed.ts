import { offeredModels } from '../ai-gateway-config.ts'
import { PROVIDER_KEY_PATTERN } from '../compatible-connection.ts'
import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { scopeOf } from './profile.ts'

import type { MexericaAiAccount } from '../ai-gateway-config.ts'
import type { Identity } from './profile.ts'

/** Only the local host supplies this turn's permission. Renewals replace the value it reads. */
export type ManagedGrant = {
  token: () => Promise<string | null>
  signal: AbortSignal
}

export type EngineManaged = {
  resolve: (
    identity: Identity,
    model: string,
  ) => Promise<{
    protocol: 'openai-chat'
    model: string
    baseUrl: string
    key: (grant: ManagedGrant) => Promise<string | null>
  }>
}

const unavailable = () => new Error('Mexerica AI is unavailable for this account.')

function combinedSignal(...signals: (AbortSignal | undefined | null)[]) {
  return AbortSignal.any(signals.filter((s): s is AbortSignal => Boolean(s)))
}

/** The account session can ask what is offered. Only a live turn can use the chat route. */
export function engineManaged(
  account: () => MexericaAiAccount,
  fetchImpl: typeof fetch = fetch,
): EngineManaged {
  return {
    async resolve(identity, model) {
      const scope = scopeOf(identity)
      const { server, owner } = identity
      const { token, signal }: MexericaAiAccount & { signal?: AbortSignal } = account()

      if (!token || !URL.canParse(server)) throw unavailable()
      const api = compatibleBaseUrl(server)
      const current = (turn?: AbortSignal) => {
        const signedIn = account()

        return (
          !signal?.aborted &&
          !turn?.aborted &&
          signedIn.userId === owner &&
          signedIn.api === server &&
          signedIn.token === token &&
          scopeOf(identity) === scope
        )
      }
      const offered = async (turn?: AbortSignal) => {
        if (!current(turn)) return false
        const models = await offeredModels({ api, userId: owner, token }, (url, init) => {
          return fetchImpl(url, {
            ...init,
            redirect: 'error',
            signal: combinedSignal(init?.signal, signal, turn),
          })
        })

        return models.includes(model) && current(turn)
      }

      if (!(await offered())) throw unavailable()

      return {
        protocol: 'openai-chat',
        baseUrl: `${api}/mexerica-ai/v1`,
        model,
        async key(grant) {
          try {
            if (!(grant.signal instanceof AbortSignal) || !(await offered(grant.signal)))
              return null
            const value = await grant.token()

            if (!current(grant.signal) || typeof value !== 'string' || value === token) return null

            return PROVIDER_KEY_PATTERN.test(value) ? value : null
          } catch {
            return null
          }
        },
      }
    },
  }
}
