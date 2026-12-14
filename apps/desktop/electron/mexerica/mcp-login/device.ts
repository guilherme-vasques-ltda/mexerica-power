import { createHash, randomUUID } from 'node:crypto'

import { publicKeyFromPrivate } from '../../vault/crypto.ts'
import {
  newEntryKey,
  openPart,
  sealPart,
  unwrapEntryKey,
  wrapEntryKey,
} from '../vault-entries/seal.ts'

import { discovery, exchange, publicRequest, requireValue, validate } from './provider.ts'
import { verifyListing } from './verify.ts'

import type { Provider, Request } from './provider.ts'

export type Binding = {
  userId: string
  teamId: string
  deviceId: string
  serverId: string
  revision: string
  botId: string
  sessionId: string
  requestId: string
  resource: string
  issuer: string
  scopes: string[]
}
export type DeviceGrant = Binding & { id: string; fingerprint: string }
export type Challenge = DeviceGrant & { executionId: string; nonce: string; deadline: number }
export type SealedGrant = { revision: number; wrapped: string; body: string }
type Secret = {
  fingerprint: string
  owner: string
  clientId: string
  refresh: string
  previous: string[]
  provider: Provider
}
type Dependencies = {
  trusted(binding: Binding): Promise<Buffer | null>
  open(url: string): Promise<void>
  request?: Request
  load(grant: DeviceGrant): Promise<SealedGrant | undefined>
  swap(
    old: SealedGrant | undefined,
    next: SealedGrant | undefined,
    grant: DeviceGrant,
  ): Promise<boolean>
  live(challenge: Challenge): Promise<boolean>
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const identity = (b: Binding) =>
  digest(
    JSON.stringify([
      b.userId,
      b.teamId,
      b.deviceId,
      b.serverId,
      b.revision,
      b.botId,
      b.sessionId,
      b.requestId,
      b.resource,
      b.issuer,
      b.scopes,
    ]),
  )
const bound = ({ userId, id }: DeviceGrant) => ({ userId, id })

function seal(grant: DeviceGrant, secret: Secret, privateKey: Buffer, revision: number) {
  const key = newEntryKey()
  const plain = Buffer.from(JSON.stringify(secret))

  try {
    return {
      revision,
      wrapped: wrapEntryKey(key, bound(grant), publicKeyFromPrivate(privateKey)),
      body: sealPart(key, 'body', bound(grant), revision, plain),
    }
  } finally {
    plain.fill(0)
    key.fill(0)
  }
}

function read(grant: DeviceGrant, stored: SealedGrant, privateKey: Buffer) {
  const key = unwrapEntryKey(stored.wrapped, bound(grant), privateKey)

  try {
    const plain = openPart(key, 'body', bound(grant), stored.revision, stored.body)

    try {
      const secret = JSON.parse(plain.toString('utf8')) as Secret

      requireValue(secret.owner === identity(grant) && secret.fingerprint === grant.fingerprint)

      return secret
    } finally {
      plain.fill(0)
    }
  } finally {
    key.fill(0)
  }
}

export function createDeviceLogin(deps: Dependencies) {
  const send = deps.request ?? publicRequest
  const active = new Map<string, { access: string; expiresAt: number }>()
  const seen = new Map<string, number>()
  const locks = new Set<string>()
  const trusted = async (binding: Binding) => {
    const key = await deps.trusted(binding)

    requireValue(key)

    return key
  }

  async function authorize(
    binding: Binding,
    signal = new AbortController().signal,
  ): Promise<DeviceGrant> {
    const grant = { ...structuredClone(binding), id: randomUUID(), fingerprint: '' }
    const lock = identity(grant)

    if (locks.has(lock)) throw new Error('MCP authorization already in progress')
    locks.add(lock)
    try {
      const privateKey = await trusted(grant)
      const current = async () => {
        signal.throwIfAborted()
        requireValue((await trusted(grant)).equals(privateKey))
      }
      const provider = await discovery(grant.resource, send)

      requireValue(
        provider.resource === grant.resource &&
          provider.issuer === grant.issuer &&
          grant.scopes.length > 0 &&
          new Set(grant.scopes).size === grant.scopes.length &&
          grant.scopes.every((s) => provider.scopes.includes(s) && /(?:^|:)read$/u.test(s)),
      )
      const { clientId, response, issued } = await exchange(
        provider,
        grant.scopes,
        send,
        (url) => deps.open(url),
        current,
        signal,
      )
      const { access, refresh, expiresAt } = validate(response, grant.scopes, issued)

      await current()
      grant.fingerprint = await verifyListing(send, grant.resource, access, async () => {
        await current()
        requireValue(expiresAt > Date.now())
      })
      await current()
      const secret = {
        owner: lock,
        clientId,
        provider,
        refresh,
        previous: [],
        fingerprint: grant.fingerprint,
      }

      requireValue(await deps.swap(undefined, seal(grant, secret, privateKey, 1), grant))
      active.set(grant.id, { access, expiresAt })
      setTimeout(() => active.delete(grant.id), Math.max(0, expiresAt - Date.now())).unref()

      return grant
    } catch {
      throw new Error('MCP authorization failed')
    } finally {
      locks.delete(lock)
    }
  }

  async function answer(
    challenge: Challenge,
    reply: (access: string, expiresAt: number) => Promise<void>,
  ) {
    const grant = structuredClone(challenge)
    const now = Date.now()

    for (const [nonce, end] of seen) if (end <= now) seen.delete(nonce)
    requireValue(
      !locks.has(grant.id) &&
        grant.executionId &&
        /^[a-f0-9]{64}$/u.test(grant.nonce) &&
        grant.deadline > now &&
        grant.deadline <= now + 30_000 &&
        !seen.has(grant.nonce),
    )
    locks.add(grant.id)
    seen.set(grant.nonce, grant.deadline)
    try {
      const key = await trusted(grant)
      const stored = await deps.load(grant)

      requireValue(stored && (await deps.live(grant)))
      const secret = read(grant, stored, key)
      let credential = active.get(grant.id)

      active.delete(grant.id)
      if (!credential || credential.expiresAt <= Date.now() + 5000) {
        const { provider, clientId, refresh } = secret

        try {
          const issued = Date.now()
          const response = await send(
            provider.token,
            new URLSearchParams({
              grant_type: 'refresh_token',
              client_id: clientId,
              refresh_token: refresh,
              resource: grant.resource,
            }),
          )
          const next = validate(response, grant.scopes, issued)
          const previous = [...secret.previous, digest(refresh)]

          requireValue(!previous.includes(digest(next.refresh)) && previous.length <= 1024)
          const rotated = seal(
            grant,
            { ...secret, refresh: next.refresh, previous },
            key,
            stored.revision + 1,
          )

          requireValue(await deps.swap(stored, rotated, grant))
          credential = { access: next.access, expiresAt: next.expiresAt }
        } catch {
          await deps.swap(stored, undefined, grant)
          throw new Error('MCP grant expired')
        }
      }
      requireValue(
        (await trusted(grant)).equals(key) &&
          (await deps.live(grant)) &&
          grant.deadline > Date.now() &&
          credential.expiresAt > Date.now(),
      )
      await reply(credential.access, credential.expiresAt)
    } catch {
      throw new Error('MCP access unavailable')
    } finally {
      locks.delete(grant.id)
    }
  }

  async function revoke(grant: DeviceGrant) {
    active.delete(grant.id)
    const stored = await deps.load(grant)

    requireValue(stored && !locks.has(grant.id))
    const secret = read(grant, stored, await trusted(grant))

    requireValue(await deps.swap(stored, undefined, grant))
    try {
      await send(
        secret.provider.revoke,
        new URLSearchParams({
          token: secret.refresh,
          client_id: secret.clientId,
          token_type_hint: 'refresh_token',
        }),
        true,
      )

      return true
    } catch {
      return false
    }
  }

  return {
    discover: (input: string) => discovery(input, send),
    authorize,
    answer,
    revoke,
    lock: () => active.clear(),
  }
}
