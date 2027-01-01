// MEP-2644: what a conversation keeps working with on the destination, before it moves. Pure rules
// over what was read; nothing here runs a tool, calls a provider or carries a key. Whatever the
// server cannot prove by reading is `unverified`, never `available`.
import { createHash } from 'node:crypto'

import { policyGrantsAny } from '../connection-policy'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { ConnectionPolicy } from '../connection-policy'

export type ServiceState = 'available' | 'read_only' | 'unavailable' | 'unverified'
export type ServiceReason =
  | 'reconnect'
  | 'not_allowed'
  | 'agent_type'
  | 'tool_limit'
  | 'offline'
  | 'paused'
  | 'not_reported'
  | 'turned_off'
  | 'not_selected'
  | 'session_stays'
  | 'not_listed'
  | 'unread'
export type DestinationService = {
  kind: 'connection' | 'computer' | 'skill'
  /** Stable within its kind; for a computer feature or skills, a fixed word the app names. */
  key: string
  /** The person's own name for a connection; absent where the app names it. */
  name?: string
  state: ServiceState
  reason?: ServiceReason
  /** It does not work where the conversation is either, for the same reason: moving loses nothing. */
  already?: true
}
export type DestinationServices = {
  /** Changes with the team, the destination, an account or a permission. */
  revision: string
  items: DestinationService[]
}

export type ConnectionRead = {
  key: string
  name: string
  source: 'plugin' | 'official' | 'mcp' | 'calendar'
  live: boolean
  /** Its registration alone already shows a turn may leave it out. */
  doubtful?: true
  /** Whether the server tells its actions apart; elsewhere a choice of some actions runs none. */
  classified: boolean
  /** Absent for official accounts, whose own Bot list already decided; null keeps the older access. */
  policy?: ConnectionPolicy | null
  /** Its registration's own mark, so a changed account never keeps an old answer. */
  mark: string
}
export type ServicesRead = {
  teamId: string
  targetId: string
  /** The destination's agent type. */
  provider: string
  /** Null when the computer is off or its state could not be read. */
  status: LocalRuntimeStatus | null
  /** Null when the list could not be read. */
  connections: ConnectionRead[] | null
  sameComputer: boolean
  /** Whether this conversation is offered commands and a terminal there now; null when unread. */
  offered: { exec: boolean; terminal: boolean } | null
  /** Null when it could not be read whether the Agent has a linked number. */
  whatsapp: boolean | null
  personalSkills: boolean | null
  /** Selected accounts this preview does not tell apart; null when unread. */
  otherConnections: boolean | null
}

const COMPUTER_FEATURES = [
  ['browser', 'localBrowser'],
  ['terminal', 'localTerminal'],
  ['screen', 'localCua'],
] as const

type Verdict = Pick<DestinationService, 'state' | 'reason'>

function connectionVerdict(read: ConnectionRead, provider: string): Verdict {
  // Antigravity is handed no official server, and drops team servers past its tool budget.
  if (provider === 'antigravity' && read.source === 'official')
    return { state: 'unavailable', reason: 'agent_type' }
  if (!read.live) return { state: 'unavailable', reason: 'reconnect' }
  if (
    read.policy &&
    (!policyGrantsAny(read.policy) || (read.policy.mode === 'selected' && !read.classified))
  )
    return { state: 'unavailable', reason: 'not_allowed' }
  if (read.doubtful) return { state: 'unverified', reason: 'unread' }
  if (provider === 'antigravity' && read.source === 'mcp')
    return { state: 'unverified', reason: 'tool_limit' }
  if (read.policy?.mode === 'selected' && read.policy.effects.every((effect) => effect === 'read'))
    return { state: 'read_only' }

  return { state: 'available' }
}

function featureVerdict(
  { status, offered }: ServicesRead,
  feature: (typeof COMPUTER_FEATURES)[number][1],
): Verdict {
  if (!status) return { state: 'unverified', reason: 'offline' }
  if (status[feature] === false) return { state: 'unavailable', reason: 'turned_off' }
  if (status[feature] !== true) return { state: 'unverified', reason: 'not_reported' }
  if (status.computerPaused) return { state: 'unavailable', reason: 'paused' }
  if (!offered) return { state: 'unverified', reason: 'unread' }
  // The browser and the screen take the same gate as commands (device-tool).
  if (!(feature === 'localTerminal' ? offered.terminal : offered.exec))
    return { state: 'unavailable', reason: 'not_selected' }

  return { state: 'available' }
}

function whatsappVerdict({ status, sameComputer, whatsapp }: ServicesRead): Verdict {
  if (whatsapp === null) return { state: 'unverified', reason: 'unread' }
  if (!status) return { state: 'unverified', reason: 'offline' }
  if (status.whatsappBridge !== true) return { state: 'unverified', reason: 'not_reported' }

  return sameComputer ? { state: 'available' } : { state: 'unverified', reason: 'session_stays' }
}

function serviceItems(read: ServicesRead): DestinationService[] {
  const items: DestinationService[] = (read.connections ?? []).map((connection) => ({
    kind: 'connection',
    key: connection.key,
    name: connection.name,
    ...connectionVerdict(connection, read.provider),
  }))

  if (!read.connections)
    items.push({ kind: 'connection', key: 'all', state: 'unverified', reason: 'unread' })
  if (read.otherConnections !== false)
    items.push({ kind: 'connection', key: 'other', state: 'unverified', reason: 'not_listed' })
  for (const [key, feature] of COMPUTER_FEATURES)
    items.push({ kind: 'computer', key, ...featureVerdict(read, feature) })
  if (read.whatsapp !== false)
    items.push({ kind: 'computer', key: 'whatsapp', ...whatsappVerdict(read) })
  if (read.personalSkills !== false)
    items.push({
      kind: 'skill',
      key: 'personal',
      ...(read.provider !== 'claude-code'
        ? { state: 'unavailable', reason: 'agent_type' }
        : read.personalSkills === null
          ? { state: 'unverified', reason: 'unread' }
          : read.status
            ? { state: 'available' }
            : { state: 'unverified', reason: 'offline' }),
    })

  return items
}

/** `current` is the computer the conversation is on, absent where it is on none. */
export function destinationServices(
  read: ServicesRead,
  current?: Pick<ServicesRead, 'provider' | 'status'>,
): DestinationServices {
  const items = serviceItems(read)
  const now = current ? serviceItems({ ...read, ...current, sameComputer: true }) : []
  const already = (item: DestinationService) =>
    item.state === 'unavailable' &&
    now.some(
      ({ kind, key, state, reason }) =>
        kind === item.kind && key === item.key && state === item.state && reason === item.reason,
    )
  const marks = (read.connections ?? []).map(({ key, mark, policy }) => [
    key,
    mark,
    policy?.mode,
    policy?.revision,
  ])

  return {
    revision: createHash('sha256')
      .update(JSON.stringify([read.teamId, read.targetId, read.provider, marks, items]))
      .digest('hex'),
    items: items.map((item) => (already(item) ? { ...item, already: true } : item)),
  }
}
