// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { checkInHours } from './check-in-hours.ts'

import type { CheckInHours } from './check-in-hours'

export const isBridgeId = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id)

/**
 * External Bots and how each one learns there is something waiting; mirrors the server's
 * catalog (`apps/backend/src/mexerica/bot-bridge/providers.ts`). Only `bell` and `poll`
 * providers go through this bridge.
 */
export const bridgeProviders = {
  grok: { label: 'Grok Bot', wake: 'bell' },
  muse: { label: 'Muse', wake: 'poll' },
  dots: { label: 'Dots', wake: 'poll' },
} as const
export type BridgeProviderId = keyof typeof bridgeProviders
export const isBridgeProvider = (value: unknown): value is BridgeProviderId =>
  value === 'grok' || value === 'muse' || value === 'dots'

/** Agents Mexerica reaches through their official API with the person's own key. */
export const agentProviders = {
  capy: { label: 'Capy' },
  devin: { label: 'Devin' },
} as const
export type AgentProviderId = keyof typeof agentProviders
export const isAgentProvider = (value: unknown): value is AgentProviderId =>
  value === 'capy' || value === 'devin'
export type AgentRemote = { id: string; name: string; description?: string }
export type AgentView = {
  /** Mexerica is reading the answers right now (for a while after each message). */
  reading: boolean
  /** Capy only: the Captain this chat talks to. */
  remote?: string
  failed?: 'unauthorized' | 'unavailable' | 'rejected'
  /** The Captain or the Devin session itself stopped with an error; absent on older servers. */
  stopped?: boolean
}

/** What the server says it accepts; an older server answers nothing and offers only Grok. */
export type BridgeCapabilities = {
  providers: { id: BridgeProviderId; wake: 'bell' | 'poll' }[]
  /** Agents reached by API; absent on older servers. */
  agents: AgentProviderId[]
  /** Providers whose connector may carry its secret in the address; empty on older servers. */
  privateAddress: BridgeProviderId[]
  /** The server stores when a Bot that comes by on its own checks in; false on older servers. */
  schedule: boolean
  /** Per-request progress on Grok and Muse; absent on older servers. */
  delivery?: 1
  personalCapy?: 1
}
export type { CheckInHours }

export type BridgeLink = {
  id: string
  name: string
  account: string
  /** The provider's name; older servers send only "Grok Bot". */
  provider: string
  activation: 'manual'
  /** Absent on older servers: the link is a Grok link. */
  providerId?: BridgeProviderId | AgentProviderId
  wake?: 'bell' | 'poll' | 'api'
  /** When the Grok connector last reached the server; null before it ever did, absent on older servers. */
  seenAt?: string | null
  expiresAt?: string
  /** The connection renews each time the connector uses it; absent on older servers. */
  renews?: boolean
  /** Grok only: the routine that wakes Grok when a message waits; absent on older servers. */
  bell?: BellView
  /** Capy and Devin only: where reading the answers stands. */
  agent?: AgentView
  /** Bots that come by on their own: the hours the owner set; absent before any was set. */
  schedule?: CheckInHours
  conversations: {
    channel: string
    kind: 'direct' | 'room'
    paused?: boolean
    /** A message sent here that Grok has not fetched yet. */
    waiting?: boolean
    /** Latest unexpired request for the active grant, on Grok and Muse only. */
    delivery?: {
      requestId: string
      noticeAcceptedAt?: string
      fetchedAt?: string
      answeredAt?: string
    }
  }[]
}
export type BellView =
  | { configured: false }
  | {
      configured: true
      on: boolean
      /** Only the host of the routine address; the key never comes back. */
      host: string
      state: 'off' | 'idle' | 'rung' | 'missed'
      notifiedAt?: string
      failed?: 'rejected' | 'unreachable'
    }

export type BridgeOp =
  | { kind: 'list' }
  | { kind: 'capabilities' }
  | { kind: 'invite'; name: string; account: string; provider?: BridgeProviderId }
  | { kind: 'enroll'; id: string; code: string }
  | { kind: 'attach'; id: string; channel: string; mode: 'direct' | 'room' }
  | { kind: 'ask'; id: string; channel: string; request: string; text: string }
  | { kind: 'pause'; id: string; channel: string; paused: boolean }
  | { kind: 'revoke'; id: string; channel?: string }
  | { kind: 'rotate'; id: string }
  | ({ kind: 'schedule'; id: string } & CheckInHours)
  | { kind: 'bell'; id: string; url: string; key: string }
  | { kind: 'bell-switch'; id: string; on: boolean }
  | { kind: 'bell-test'; id: string }
  | { kind: 'agent-status' }
  | { kind: 'agent-connect'; provider: AgentProviderId; key: string; org?: string }
  | { kind: 'agent-remotes'; provider: AgentProviderId }
  | { kind: 'agent-open'; provider: AgentProviderId; remote: string; name: string }
  | { kind: 'agent-disconnect'; provider: AgentProviderId }
  | { kind: 'capy-captains'; revision?: string; cursor?: string }
  | { kind: 'capy-select'; revision: string; captain: string; selected: boolean }
  | { kind: 'capy-history'; revision: string; captain: string; after?: string }
  | { kind: 'capy-crew'; revision: string; captain: string }
  | { kind: 'capy-subagents'; revision: string; captain: string; thread: string; after?: string }

export type WindowBotBridgeApi = {
  mexericaBotBridge?: (
    teamId: string,
    op: BridgeOp,
    scope?: { epoch: number; userId: string },
  ) => Promise<unknown>
  mexericaOpenBotSetup?: (provider: BridgeProviderId) => Promise<void>
}

/** The provider's own page the app may open for setup: a fixed address, never one from input. */
export function botSetupPage(provider: unknown) {
  if (provider === 'grok') return { url: 'https://grok.com/', title: 'Grok' }
  throw new Error('Unknown Bot provider')
}

export function bridgeRequest(teamId: unknown, input: unknown) {
  if (
    typeof teamId !== 'string' ||
    !/^[0-9a-f]{24}$/u.test(teamId) ||
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  )
    throw new Error('Invalid Bot bridge operation')
  const op = input as Record<string, unknown>
  const id = (value: unknown) => {
    if (!isBridgeId(value)) throw new Error('Invalid Bot bridge identifier')

    return value
  }
  const text = (value: unknown, max: number) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
      throw new Error('Invalid Bot bridge text')

    return value.trim()
  }
  const agent = (value: unknown) => {
    if (!isAgentProvider(value)) throw new Error('Invalid Bot provider')

    return value
  }
  const match = (value: unknown, pattern: RegExp) => {
    if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid Capy operation')
    return value
  }
  const revision = () => match(op.revision, /^[\w:.-]{1,36}$/u)
  const remoteId = (value: unknown) => match(value, /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u)
  let body: BridgeOp

  switch (op.kind) {
    case 'list':
      body = { kind: 'list' }
      break
    case 'capabilities':
      body = { kind: 'capabilities' }
      break
    case 'invite':
      if (op.provider !== undefined && !isBridgeProvider(op.provider))
        throw new Error('Invalid Bot provider')
      body = {
        kind: 'invite',
        name: text(op.name, 80),
        account: text(op.account, 80),
        ...(op.provider === undefined ? {} : { provider: op.provider }),
      }
      break
    case 'enroll':
      if (typeof op.code !== 'string' || !/^[\w-]{43}$/u.test(op.code))
        throw new Error('Invalid invitation')
      body = { kind: op.kind, id: id(op.id), code: op.code }
      break
    case 'attach':
      if (op.mode !== 'direct' && op.mode !== 'room') throw new Error('Invalid conversation type')
      body = { kind: op.kind, id: id(op.id), channel: id(op.channel), mode: op.mode }
      break
    case 'ask':
      body = {
        kind: op.kind,
        id: id(op.id),
        channel: id(op.channel),
        request: id(op.request),
        text: text(op.text, 4000),
      }
      break
    case 'pause':
      if (typeof op.paused !== 'boolean') throw new Error('Invalid pause state')
      body = { kind: op.kind, id: id(op.id), channel: id(op.channel), paused: op.paused }
      break
    case 'revoke':
      body = {
        kind: op.kind,
        id: id(op.id),
        ...(op.channel === undefined ? {} : { channel: id(op.channel) }),
      }
      break
    case 'bell':
      body = { kind: op.kind, id: id(op.id), url: text(op.url, 2048), key: text(op.key, 600) }
      break
    case 'bell-switch':
      if (typeof op.on !== 'boolean') throw new Error('Invalid bell state')
      body = { kind: op.kind, id: id(op.id), on: op.on }
      break
    case 'schedule':
      body = { kind: op.kind, id: id(op.id), ...checkInHours(op) }
      break
    case 'bell-test':
    case 'rotate':
      body = { kind: op.kind, id: id(op.id) }
      break
    case 'agent-status':
      body = { kind: 'agent-status' }
      break
    case 'agent-connect':
      if (
        op.org !== undefined &&
        (typeof op.org !== 'string' || !/^org-[\w-]{2,80}$/u.test(op.org))
      )
        throw new Error('Invalid organization')
      body = {
        kind: op.kind,
        provider: agent(op.provider),
        key: text(op.key, 600),
        ...(op.org === undefined ? {} : { org: op.org }),
      }
      break
    case 'agent-remotes':
    case 'agent-disconnect':
      body = { kind: op.kind, provider: agent(op.provider) }
      break
    case 'agent-open':
      if (typeof op.remote !== 'string' || !/^[\w.:-]{1,100}$/u.test(op.remote))
        throw new Error('Invalid agent')
      body = {
        kind: op.kind,
        provider: agent(op.provider),
        remote: op.remote,
        name: text(op.name, 80),
      }
      break
    case 'capy-captains':
      body = {
        kind: op.kind,
        ...(op.revision === undefined ? {} : { revision: revision() }),
        ...(op.cursor === undefined
          ? {}
          : { cursor: match(op.cursor, /^\d{1,15}:[A-Za-z0-9_-]{1,100}$/u) }),
      }
      break
    case 'capy-select':
      if (typeof op.selected !== 'boolean') throw new Error('Invalid Capy selection')
      body = {
        kind: op.kind,
        revision: revision(),
        captain: remoteId(op.captain),
        selected: op.selected,
      }
      break
    case 'capy-history':
    case 'capy-crew':
    case 'capy-subagents': {
      const base = { revision: revision(), captain: remoteId(op.captain) }
      const after =
        op.after === undefined
          ? {}
          : {
              after: match(
                op.after,
                op.kind === 'capy-subagents' ? /^[\x21-\x7e]{1,200}$/u : /^[\w-]{13,26}$/u,
              ),
            }
      body =
        op.kind === 'capy-subagents'
          ? { kind: op.kind, ...base, thread: remoteId(op.thread), ...after }
          : op.kind === 'capy-history'
            ? { kind: op.kind, ...base, ...after }
            : { kind: op.kind, ...base }
      break
    }
    default:
      throw new Error('Unknown Bot bridge operation')
  }

  return { path: `/mexerica-bot-bridge/owner/${teamId}`, body }
}

export const externalMention = (id: string) => `bridge:${id}`
export function externalMentionId(value: string) {
  const id = value.startsWith('bridge:') ? value.slice('bridge:'.length) : ''

  return isBridgeId(id) ? id : undefined
}

export function chooseExternalDestination(
  links: BridgeLink[],
  channel: string,
  mentions: readonly string[],
): { link?: BridgeLink; refused: boolean } {
  const directed = [...new Set(mentions.filter((id) => id.startsWith('bridge:')))]
  const direct = links.find((bot) =>
    bot.conversations.some((c) => c.channel === channel && c.kind === 'direct'),
  )
  const linked =
    directed.length === 1 ? links.find((bot) => bot.id === externalMentionId(directed[0]!)) : direct
  const grant = linked?.conversations.find((c) => c.channel === channel)

  if (
    directed.length &&
    (directed.length !== 1 ||
      mentions.some((id) => !id.startsWith('bridge:')) ||
      (direct && linked?.id !== direct.id) ||
      !grant)
  )
    return { refused: true }
  if (grant?.paused) return { refused: true }

  return { link: linked && grant ? linked : undefined, refused: false }
}

/** The link's provider: links from older servers are Grok links. */
export const linkProviderId = (
  link: Pick<BridgeLink, 'providerId'>,
): BridgeProviderId | AgentProviderId => link.providerId ?? 'grok'

/** A chat with a Capy Captain or with Devin, reached by their API. */
export const isAgentLink = (link: Pick<BridgeLink, 'providerId'>) =>
  isAgentProvider(link.providerId)
