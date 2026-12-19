import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { createSealer } from '@/lib/byos/secrets/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { webhookKeyEnvs } from '../webhook-secrets'

import { AgentApiError, agentClients } from './agent-clients'
import { externalBotProviders } from './providers'
import {
  bridgeLinks,
  channelGuard,
  channelText,
  conflict,
  hash,
  key as newKey,
  linkLife,
  live,
  member,
  unavailable,
} from './store'
import { append } from './turns'

import type { AgentAccount, AgentProvider } from './agent-clients'
import type { Link, Scope } from './store'
import type { EncryptedSecret } from '@/lib/byos/secrets/shared'

/** The person's key for one provider: sealed, never sent back to the app nor to any Bot. */
export type AgentAccountDoc = Scope & {
  _id: string
  provider: AgentProvider
  key: EncryptedSecret
  org?: string
  savedAt: Date
}

/** What a chat with an `api` provider keeps: where to send and where reading stopped. */
export type AgentState = {
  remoteId?: string
  cursor?: string
  /** Read answers until then; extended by every message the person sends. */
  watchUntil?: Date
  nextAt?: Date
  claim?: string
  claimUntil?: Date
  idle?: number
  failed?: 'unauthorized' | 'unavailable' | 'rejected'
}

export const agentProviders = ['capy', 'devin'] as const satisfies readonly AgentProvider[]
export const agentAccounts = () =>
  db().collection<AgentAccountDoc>('mexerica_external_agent_accounts')

const WATCH_MS = 6 * 3_600_000
const TICK_MS = 5_000
const CLAIM_MS = 120_000
const FAST_MS = 10_000
const SLOW_MS = 60_000

const sealer = createSealer({
  subject: 'external agent API key',
  keyEnvs: webhookKeyEnvs(['LINODE_BYOK_ENCRYPTION_KEY', 'CLOUDFLARE_BYOK_ENCRYPTION_KEY']),
  keyId: () => config.byos.linode.encryptionKeyId,
  recovery: 'Paste the API key again.',
})

const accountId = (scope: Scope, provider: AgentProvider) =>
  `${scope.teamId}:${scope.userId}:${provider}`

const invalid = () => new AppError(400, 'bridge_invalid', 'Entrada inválida.')

/** The key alone, or as the "Bearer …" line some pages offer to copy. */
export function agentKey(raw: string) {
  const value = raw.trim().replace(/^bearer\s+/iu, '')

  return /^[\x21-\x7e]{16,512}$/u.test(value) ? value : undefined
}

export async function connectAgent(
  scope: Scope,
  provider: AgentProvider,
  rawKey: string,
  rawOrg?: string,
) {
  const value = agentKey(rawKey)
  const org = rawOrg?.trim()

  if (!value || (provider === 'devin' && !/^org-[\w-]{2,80}$/u.test(org ?? ''))) throw invalid()
  if (!sealer.available()) throw unavailable()
  await member(scope)
  await agentAccounts().updateOne(
    { _id: accountId(scope, provider) },
    {
      $set: {
        ...scope,
        provider,
        key: sealer.seal(value),
        ...(provider === 'devin' ? { org } : {}),
        savedAt: new Date(),
      },
      ...(provider === 'devin' ? {} : { $unset: { org: '' } }),
    },
    { upsert: true },
  )
  // A new key may fix chats that stopped on the old one.
  await bridgeLinks().updateMany({ ...scope, provider, 'agent.failed': { $exists: true } }, [
    { $unset: 'agent.failed' },
  ])
}

async function account(scope: Scope, provider: AgentProvider): Promise<AgentAccount | undefined> {
  const saved = await agentAccounts().findOne({ _id: accountId(scope, provider) })

  return saved
    ? { key: sealer.open(saved.key), ...(saved.org ? { org: saved.org } : {}) }
    : undefined
}

function apiFailure(error: unknown) {
  if (!(error instanceof AgentApiError)) throw error
  if (error.kind === 'unauthorized')
    return new AppError(409, 'agent_unauthorized', 'Chave recusada.')

  return new AppError(503, 'agent_unavailable', 'Serviço indisponível.')
}

/** Whether a key is saved, never the key. */
export async function agentStatus(scope: Scope) {
  await member(scope)
  const saved = await agentAccounts()
    .find({ ...scope }, { projection: { provider: 1, org: 1 } })
    .toArray()

  return agentProviders.map((provider) => ({
    provider,
    connected: saved.some((item) => item.provider === provider),
  }))
}

export async function agentRemotes(scope: Scope, provider: AgentProvider) {
  await member(scope)
  const saved = await account(scope, provider)

  if (!saved) throw unavailable()
  try {
    return await agentClients[provider].remotes(saved)
  } catch (error) {
    throw apiFailure(error)
  }
}

/** A chat with one Captain (or with Devin): a link the app then attaches to a private chat. */
export async function openAgent(
  scope: Scope,
  provider: AgentProvider,
  remoteId: string,
  name: string,
) {
  await member(scope)
  const saved = await account(scope, provider)

  if (!saved) throw unavailable()
  const remotes = await agentClients[provider].remotes(saved).catch((error: unknown) => {
    throw apiFailure(error)
  })
  const remote = remotes.find((item) => item.id === remoteId)

  if (!remote) throw unavailable()
  const cursor = await agentClients[provider]
    .start(saved, provider === 'capy' ? remote.id : undefined)
    .catch((error: unknown) => {
      throw apiFailure(error)
    })
  const id = randomUUID()

  if ((await bridgeLinks().countDocuments(live(scope), { limit: 12 })) >= 12) throw conflict()
  await bridgeLinks().updateOne(
    { _id: id },
    [
      {
        $set: {
          ...scope,
          name: { $literal: (name.trim() || remote.name).slice(0, 80) },
          account: { $literal: externalBotProviders[provider].label },
          provider: { $literal: provider },
          // Never handed out: these links are reached only through Mexerica's own calls.
          bearer: { $literal: hash(newKey()) },
          grants: [],
          turns: [],
          expiresAt: linkLife(),
          agent: {
            $literal: {
              ...(provider === 'capy' ? { remoteId: remote.id } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
        },
      },
    ],
    { upsert: true },
  )

  return { id }
}

export async function disconnectAgent(scope: Scope, provider: AgentProvider) {
  await member(scope)
  await agentAccounts().deleteOne({ _id: accountId(scope, provider) })
  await bridgeLinks().updateMany(
    { ...scope, provider },
    { $set: { revoked: true }, $unset: { bearer: '', agent: '' } },
  )
}

/** The person wrote to the agent: send soon and keep reading its answers for a while. */
export async function agentDue(id: string) {
  await bridgeLinks().updateOne({ _id: id, provider: { $in: [...agentProviders] } }, [
    {
      $set: {
        'agent.nextAt': '$$NOW',
        'agent.idle': 0,
        'agent.watchUntil': {
          $dateAdd: { startDate: '$$NOW', unit: 'millisecond', amount: WATCH_MS },
        },
        expiresAt: linkLife(),
      },
    },
  ])
}

export function agentView(link: Pick<Link, 'agent'>) {
  return {
    ...(link.agent?.failed ? { failed: link.agent.failed } : {}),
    reading: Boolean(link.agent?.watchUntil && link.agent.watchUntil > new Date()),
  }
}

type Due = Link & { provider: AgentProvider; agent: AgentState }

async function claimOne(skipTeams: readonly string[]): Promise<Due | null> {
  const claim = randomUUID()
  const now = new Date()
  const claimed = await bridgeLinks().findOneAndUpdate(
    {
      teamId: { $nin: [...skipTeams] },
      provider: { $in: [...agentProviders] },
      revoked: { $ne: true },
      bearer: { $exists: true },
      'agent.nextAt': { $lte: now },
      'agent.failed': { $exists: false },
      $or: [{ 'agent.claimUntil': { $exists: false } }, { 'agent.claimUntil': { $lte: now } }],
      $expr: { $gt: ['$expiresAt', '$$NOW'] },
    },
    { $set: { 'agent.claim': claim, 'agent.claimUntil': new Date(now.getTime() + CLAIM_MS) } },
    { returnDocument: 'after' },
  )

  return claimed?.agent?.claim === claim ? (claimed as Due) : null
}

/** One pass for one chat: send what waits, then bring back what the agent answered. */
export async function serveAgent(link: Due) {
  const scope = { teamId: link.teamId, userId: link.userId }
  const mine = { _id: link._id, 'agent.claim': link.agent.claim }
  const release = { 'agent.claim': '', 'agent.claimUntil': '' } as const
  const grant = link.grants.find((item) => item.kind === 'direct' && !item.paused)
  const now = new Date()

  try {
    await member(scope)
    const saved = await account(scope, link.provider)

    if (!saved) throw new AgentApiError('unauthorized')
    if (!grant) {
      await bridgeLinks().updateOne(mine, { $unset: { ...release, 'agent.nextAt': '' } })

      return
    }
    const client = agentClients[link.provider]
    let remoteId = link.agent.remoteId

    for (const turn of link.turns) {
      if (turn.state !== 'pending' || turn.epoch !== grant.epoch || turn.expiresAt <= now) continue
      remoteId = await client.send(
        saved,
        { remoteId, cursor: link.agent.cursor },
        turn.text,
        turn.id,
      )
      await bridgeLinks().updateOne(
        { ...mine, turns: { $elemMatch: { id: turn.id, state: 'pending' } } },
        {
          $set: {
            'turns.$.state': 'answered',
            'turns.$.answerHash': 'sent',
            'agent.remoteId': remoteId,
          },
        },
      )
    }
    const { items, cursor } = await client.read(saved, { remoteId, cursor: link.agent.cursor })

    if (items.length) {
      const guard = await channelGuard(scope, grant.channel)

      for (const item of items)
        await append(
          scope,
          grant,
          `agent-reply-${link._id}-${hash(item.id).slice(0, 32)}`,
          channelText(item.text),
          {
            version: 1,
            source: 'agent.thread',
            sender: { type: 'agent', id: link._id, displayName: link.name },
            sentAt: new Date().toISOString(),
          },
          guard,
          async (session) => {
            await member(scope, session)
          },
        )
    }
    const idle = items.length ? 0 : (link.agent.idle ?? 0) + 1
    const watching = link.agent.watchUntil && link.agent.watchUntil > now

    await bridgeLinks().updateOne(mine, {
      $set: {
        ...(cursor ? { 'agent.cursor': cursor } : {}),
        'agent.idle': idle,
        ...(watching
          ? { 'agent.nextAt': new Date(now.getTime() + (idle > 30 ? SLOW_MS : FAST_MS)) }
          : {}),
        seenAt: now,
      },
      $unset: { ...release, ...(watching ? {} : { 'agent.nextAt': '' }) },
    })
  } catch (error) {
    const kind =
      error instanceof AgentApiError
        ? error.kind
        : error instanceof AppError && error.status < 500
          ? 'rejected'
          : undefined

    if (!kind) logError('External agent pass failed', error)
    await bridgeLinks().updateOne(mine, {
      $set:
        kind === 'unauthorized' || kind === 'rejected'
          ? { 'agent.failed': kind }
          : { 'agent.nextAt': new Date(now.getTime() + SLOW_MS) },
      $unset: {
        ...release,
        ...(kind === 'unauthorized' || kind === 'rejected' ? { 'agent.nextAt': '' } : {}),
      },
    })
  }
}

export async function serveDueAgents(skipTeams: readonly string[] = [], limit = 10) {
  let done = 0

  for (; done < limit; done++) {
    const link = await claimOne(skipTeams)

    if (!link) break
    await serveAgent(link)
  }

  return done
}

export function startAgentSweep({
  global,
  allowed,
  disabledTeams,
}: {
  global: boolean
  allowed: readonly unknown[]
  disabledTeams: readonly string[]
}): () => void {
  if (!global && !allowed.length) return () => {}
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void serveDueAgents(disabledTeams)
      .catch((error: unknown) => logError('External agent sweep failed', error))
      .finally(() => {
        running = false
      })
  }, TICK_MS)

  return () => clearInterval(timer)
}
