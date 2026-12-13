import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { unavailable } from './bindings.ts'

import type { Sources } from './bindings.ts'
import type { ManagedGrant } from './managed.ts'
import type { Identity } from './profile.ts'
import type { Offer, ReadVault } from './vps-vault.ts'

export function sameConnection(a: Offer, b: Offer) {
  return (
    a.kind === b.kind &&
    a.revision === b.revision &&
    a.model === b.model &&
    (a.kind !== 'card' ||
      (b.kind === 'card' && a.protocol === b.protocol && a.baseUrl === b.baseUrl))
  )
}

// A renewal may race an outstanding check. Only retry with a different, live credential.
async function currentAuthorization<T>(
  read: () => string | null | Promise<string | null>,
  verify: (token: string) => Promise<T>,
) {
  const token = await read()

  if (!token) throw unavailable()
  let result: T

  try {
    result = await verify(token)
    if (token === (await read())) return result
  } catch {
    if (token === (await read())) throw unavailable()
  }
  const next = await read()

  if (!next || next === token) throw unavailable()
  result = await verify(next)
  if (next !== (await read())) throw unavailable()

  return result
}

// The joined device has no account session. Only the current turn can ask the gateway.
function managedKey(baseUrl: string, model: string, grant: ManagedGrant) {
  return currentAuthorization(grant.token, async (token) => {
    const response = await fetch(baseUrl + '/models', {
      headers: { authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.any([grant.signal, AbortSignal.timeout(8000)]),
    })

    if (!response.ok) throw unavailable()
    const data = ((await response.json()) as { data?: { id?: unknown }[] }).data

    if (!Array.isArray(data) || !data.some((entry) => entry.id === model)) throw unavailable()

    return token
  })
}

export function vpsLease(
  identity: Identity,
  instanceId: string,
  offer: Offer,
  read: ReadVault,
  interval = 3000,
): NonNullable<Sources['vault']> {
  const model = offer.model
  const baseUrl =
    offer.kind === 'card' ? offer.baseUrl : compatibleBaseUrl(identity.server) + '/mexerica-ai/v1'
  const protocol = offer.kind === 'card' ? offer.protocol : 'openai-chat'

  return (binding, turn) => {
    if (binding.model !== model || binding.managed !== (offer.kind === 'managed'))
      throw unavailable()
    const access = turn?.access
    const signal = turn?.signal

    if (
      turn &&
      (!access || !signal || access.instanceId !== instanceId || turn.revision !== offer.revision)
    )
      throw unavailable()

    async function check(issue: boolean) {
      if (!access || !signal || !turn) throw unavailable()
      const { chat, team } = access
      const reply = await currentAuthorization(access.token, (token) =>
        read({ chat, team, instanceId, revision: offer.revision, token, issue }, signal),
      )

      signal.throwIfAborted()
      if (!sameConnection(reply, offer)) throw unavailable()
      if (offer.kind === 'managed') {
        if (!turn.grant) throw unavailable()

        return managedKey(baseUrl, model, turn.grant)
      }

      if (issue && !reply.key) throw unavailable()

      return reply.key ?? null
    }

    // One watchdog for the entire turn, also while waiting for the provider or a tool.
    let timer: ReturnType<typeof setTimeout> | undefined
    const watch = () => {
      if (!access || !signal || signal.aborted) return
      timer = setTimeout(() => {
        void check(false).then(watch, access.cancel)
      }, interval)
      timer.unref()
    }

    if (turn && signal && access) {
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
      watch()
    }

    return {
      baseUrl,
      protocol,
      model,
      key: async () => {
        try {
          return await check(true)
        } catch {
          access?.cancel()

          return null
        }
      },
    }
  }
}
