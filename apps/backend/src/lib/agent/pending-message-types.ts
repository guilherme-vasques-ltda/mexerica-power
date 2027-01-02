// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isPauseNote } from '@/mexerica/turn-pause/actor'

import type { InputRequest } from './db/pending-decision'
import type { AgentCredentialAccess } from './db/shared'
import type { MessageMetadata } from './message-metadata'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { ReservedFire } from '@/mexerica/reserve-policy'
import type { UIMessage } from 'ai'

/** An app send the backend queued. It runs later as its sender's own chat turn,
 *  on the stream the sender's device opened, so only that device runs its tools. */
export type QueuedChatTurn = {
  streamId: string
  message: UIMessage
  locale: string
  localTools: boolean
  initialSessionConfig?: RuntimeDefaults
  /** The sender's client draws the secure input card. */
  secretCard?: boolean
  /** The sender's client shows an undo for what was done without asking. */
  actionUndo?: boolean
  /** That undo covers an edit in My tasks too. */
  taskUndo?: boolean
  /** Chart types the sender's client can draw. */
  chartTypes?: string[]
  /** Chat UI blocks the sender's client can draw. */
  uiCatalog?: string[]
  /** The sender's client draws the card of a paused turn (MEP-1574). */
  turnPause?: true
  /** The question this message answers, resolved when the queued turn is admitted. */
  decisionReplyTo?: string
  kubeContext?: string
  canvasContext?: string
  diagramId?: string
  currentUrl?: string | null
  credentialAccess?: AgentCredentialAccess
  /** Mexerica: recorded by the server when the send came from a signed-in app (owner-typed.ts). */
  signedIn?: true
  /** A verified composer send with text, eligible to close decision cards. */
  composer?: true
  /** Mexerica: the same send with only a file or a crop: it too drops what Skyberga had left. */
  filesOnly?: true
}

import type { AnswerAttachment } from '@/mexerica/decision-answer-files/validate'

export type PendingUserMessage = {
  /** Server-side provenance for a single cron fire, including delayed delivery. */
  scheduledTriggerId?: string
  triggerTimeoutSeconds?: number
  /**
   * Mexerica (MEP-781): the slot that cron fire was for, from its scheduler (ISO, to the
   * minute). Absent on messages queued before it existed; `receivedAt` stays its arrival.
   */
  scheduledFor?: string
  /** A reserved fire must still be within its reviewed limits when its Agent starts. */
  reservedFire?: ReservedFire
  /** Mexerica (MEP-1574): the consent a reads check passed under; checked again before the turn runs. */
  gateConsent?: string
  id: string
  /** Execution principal this instruction is allowed to steer. */
  actorUserId?: string
  metadata?: MessageMetadata
  /** A task or agent token sent it, whichever sender `metadata` names. */
  byAgent?: true
  /** Fully rendered for the model by the bridge that received it, so draining
   *  never has to know which channel the message came from. */
  contentHash?: string
  renderedText: string
  source: string
  receivedAt: string
  /** Set for an app send: the turn it starts is a chat turn, never folded into another. */
  chat?: QueuedChatTurn
  /** Times a turn took this message and could not run it. */
  attempts?: number
  /** Those of `attempts` up to the last that found its computer away: they do not lengthen its wait. */
  awayTries?: number
  /** A runtime that kept refusing it: no replica tries again before this time. */
  retryAfter?: string
  /** When the try that set `retryAfter` was refused: its own releases come just after. */
  refusedAt?: string
  /** When a turn first found its computer offline or failed to start; reported once that outlasts the grace. */
  offlineSince?: string
  /** Its last try was refused for the usage limit, which resets at `until` when known.
   *  `unknownTries` counts the refusals in a row that had no reset ahead. */
  usageHold?: { until?: string; unknownTries?: number }
  /** Mexerica (MEP-2978): its last try found its computer without free memory. */
  memoryHold?: true
  /** The question this notice answers: open again when the notice never runs. */
  answers?: InputRequest
  answerSessionId?: string
  answerAttachments?: AnswerAttachment[]
  /** A chat the turn speaks in though no post woke it there, such as a new Bot's first words: it shows the Bot typing. */
  speaksIn?: string
  /** Mexerica (MEP-1647): it runs alone, so what else waits does not change what its turn may do. */
  ownTurn?: true
  packageRoutineId?: string
  /**
   * Mexerica (MEP-796): its sender chose to hold it for an offline computer until `expiresAt`.
   * Its record (mexerica/computer-wait) decides whether it may still run.
   */
  computerWait?: { waitId: string; expiresAt: string; runtimeLabel?: string }
  /**
   * Mexerica (MEP-796): its place in the session's durable order, shared by every replica. A
   * sequenced message is inserted before any entry with a higher one, so a held send restored
   * from its record never lands behind messages admitted after it.
   */
  queueSequence?: number
  /** Mexerica (MEP-1558): a webhook message its owner released. Each is its own, whatever its text. */
  heldMessage?: true
  /** Mexerica (MEP-1780): the owner pressed Run now, so it runs even while its Trigger is paused. */
  manualFire?: true
  /** Mexerica (MEP-2767): which instructions an automation's fire was written from. */
  automationInstructions?: string
  /** Mexerica (MEP-1780): a recovery is dropped if its account or schedule changed in the queue. */
  routineRecovery?: string
  /** Mexerica (MEP-1790): the owner watches this run. Its value is what the automation was then. */
  rehearsal?: string
}

// A resource wake-up is only "<event> on <PR>"; the session reads the PR itself.
// One identical to a parked wake-up adds nothing, so it takes no slot. Distinct
// events keep one each, and the parked one keeps its acknowledged id. An app
// message keeps its client id, so a resent copy of one already waiting is the same.
export function wakeUpKey(message: PendingUserMessage): string {
  if (message.heldMessage) return `held ${message.id}`
  if (message.rehearsal) return `rehearsal ${message.id}`
  if (message.routineRecovery) return `routine-recovery ${message.id}`
  if (message.source === 'app' || message.computerWait) return `app ${message.id}`
  if (message.source === 'agent.thread' && message.metadata?.botTopicRelay)
    return `bot-topic ${message.id}`
  const url = message.source === 'agent.resource' ? message.metadata?.resourceUrl : undefined

  if (!url) return ''
  const pauseVersion = message.metadata?.groupPauseVersion

  return pauseVersion
    ? `${url} ${pauseVersion} ${message.renderedText}`
    : `${url} ${message.renderedText}`
}

/** The usage limit holding the queue: its reset only when known, and none once it has passed. */
export function usageHeld(head: PendingUserMessage | undefined) {
  const hold = head?.usageHold
  const until = hold?.until

  if (!hold || (until && Date.parse(until) <= Date.now())) return

  return { reason: 'usage_limit' as const, ...(until ? { until } : {}) }
}

/** What holds the queue, for the apps. One without `memoryHeld` reads any `held` as a usage limit. */
export function queueHolds(head: PendingUserMessage | undefined) {
  const held = usageHeld(head)

  return { ...(held ? { held } : {}), ...(head?.memoryHold ? { memoryHeld: true } : {}) }
}

// With no reset to wait for, about 25 hours of tries: longer than a rolling daily allowance.
const UNKNOWN_RESET_TRIES = 30

/** Refused for usage this often in a row with no reset ahead: the next refusal fails the message. */
export const usageTriesSpent = (head: PendingUserMessage | undefined) =>
  (head?.usageHold?.unknownTries ?? 0) >= UNKNOWN_RESET_TRIES

/** An answer keeps its own wait, with its question (#3055). A message out of tries fails. */
export const waitsForUsage = (messages: readonly PendingUserMessage[]) =>
  !messages.some((message) => message.answers) && !usageTriesSpent(messages[0])

/** A chat a turn shows typing in though no post there woke it: an answered question's, or a new Bot's own. */
export const speaksInOf = (message: Pick<PendingUserMessage, 'answers' | 'speaksIn'>) =>
  message.answers?.channelId ?? message.speaksIn

// Answered in the transcript, so any turn can take them. A channel message
// (Slack, Lark, Discord) is answered in its channel by the handler that got it.
export const TRANSCRIPT_SOURCES = [
  'agent.thread',
  'agent.resource',
  'mcp',
  'app',
  'app.computer_wait',
] as const

// The queue owner's own messages may predate actor stamping.
export function parkedFor(userId: string, actorUserId: string, sources?: readonly string[]) {
  return (message: PendingUserMessage) =>
    (message.actorUserId === actorUserId || (!message.actorUserId && actorUserId === userId)) &&
    (!sources || sources.includes(message.source))
}

/**
 * Mexerica: a notice someone other than the owner left the agent, such as a teammate's answer to its
 * question or the browser they handed back. It runs as a turn of its own, as that person, never as the owner.
 */
export const isTeammateNotice = (message: PendingUserMessage, ownerUserId: string) =>
  message.source === 'agent.resource' && (message.actorUserId ?? ownerUserId) !== ownerUserId

// Private plugin instructions must never share a turn with another channel or scheduled event.
export const requiresOwnTurn = (message: PendingUserMessage) =>
  Boolean(
    message.chat ||
    message.ownTurn ||
    message.metadata?.botTopicRelay ||
    isPauseNote(message) ||
    (message.source === 'agent.resource' &&
      (message.triggerTimeoutSeconds !== undefined ||
        message.metadata?.sender.id === 'mexerica:plugins')),
  )
