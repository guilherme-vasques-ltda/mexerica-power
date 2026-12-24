import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { createSealer } from '@/lib/byos/secrets/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { webhookKeyEnvs } from '../webhook-secrets'

import { AgentApiError, agentClients } from './agent-clients'
import { externalBotProviders } from './providers'
import {
  bridgeLinks,
  conflict,
  hash,
  key as newKey,
  linkLife,
  live,
  member,
  unavailable,
} from './store'

import type { AgentAccount, AgentProvider } from './agent-clients'
import type { Link, Scope } from './store'
import type { EncryptedSecret } from '@/lib/byos/secrets/shared'
import type { ClientSession } from 'mongodb'

/** The person's key for one provider: sealed, never sent back to the app nor to any Bot. */
export type AgentAccountDoc = Scope & {
  _id: string
  provider: AgentProvider
  key: EncryptedSecret
  org?: string
  savedAt: Date
  /** Capy sources this person shows under a team project in Tasks (MEP-1940). Ids only. */
  links?: CapyLink[]
}

export type CapyLink = {
  source: 'captain' | 'project'
  sourceId: string
  mexericaProject: string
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
  /** The Captain or the Devin session itself stopped with an error; cleared once it works again. */
  stopped?: boolean
}

export const agentProviders = ['capy', 'devin'] as const satisfies readonly AgentProvider[]
export const agentAccounts = () =>
  db().collection<AgentAccountDoc>('mexerica_external_agent_accounts')

const WATCH_MS = 6 * 3_600_000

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
  await agentClients[provider]
    .check({ key: value, ...(org ? { org } : {}) })
    .catch((error: unknown) => {
      // A wrong organization answers like a wrong key: either way the pasted values are refused.
      throw error instanceof AgentApiError && error.kind === 'rejected'
        ? apiFailure(new AgentApiError('unauthorized'))
        : apiFailure(error)
    })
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

export async function personalCapyAccount(scope: Scope, session: ClientSession) {
  const saved = await agentAccounts().findOne(
    { _id: accountId(scope, 'capy'), ...scope, provider: 'capy' },
    { session },
  )

  if (!saved) return null

  return {
    open: () => sealer.open(saved.key),
    revision: hash(`${saved.key.iv}:${saved.key.authTag}:${saved.key.ciphertext}`),
    links: saved.links ?? [],
    save: (link: Omit<CapyLink, 'mexericaProject'> & { mexericaProject: string | null }) =>
      saveCapyLink(saved, link),
  }
}

/** Replaces one source's link in a single write; null removes it. False when the key changed. */
async function saveCapyLink(
  saved: AgentAccountDoc,
  {
    source,
    sourceId,
    mexericaProject,
  }: Omit<CapyLink, 'mexericaProject'> & { mexericaProject: string | null },
) {
  const others = {
    $filter: {
      input: { $ifNull: ['$links', []] },
      cond: {
        $not: [
          { $and: [{ $eq: ['$$this.source', source] }, { $eq: ['$$this.sourceId', sourceId] }] },
        ],
      },
    },
  }
  const links =
    mexericaProject === null
      ? others
      : { $concatArrays: [others, [{ $literal: { source, sourceId, mexericaProject } }]] }
  const result = await agentAccounts().updateOne({ _id: saved._id, 'key.iv': saved.key.iv }, [
    { $set: { links } },
  ])

  return result.matchedCount === 1
}

export async function account(
  scope: Scope,
  provider: AgentProvider,
): Promise<AgentAccount | undefined> {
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
    ...(link.agent?.stopped ? { stopped: true } : {}),
    // Which Captain, so the app can open the chat that already exists instead of a second one.
    ...(link.agent?.remoteId && !link.agent.remoteId.startsWith('devin-')
      ? { remote: link.agent.remoteId }
      : {}),
    reading: Boolean(link.agent?.watchUntil && link.agent.watchUntil > new Date()),
  }
}
