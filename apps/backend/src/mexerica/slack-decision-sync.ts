import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { getSlackChannelMapping } from '@/lib/slack/agent-bot'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import { withDistributedSlackCardLock } from './slack-decision-lock'

import type { SlackCardLeaseGuard } from './slack-decision-lock'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

const TRANSIENT_SLACK_ERROR_CODES = new Set([
  'rate_limited',
  'ratelimited',
  '429',
  'internal_error',
  'service_unavailable',
  'fatal_error',
  'request_timeout',
])

const TRANSIENT_NETWORK_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
])

const TRANSIENT_HTTP_STATUS_CODES = new Set([429, 500, 502, 503, 504])

const MAX_ERROR_CAUSE_DEPTH = 5

function isTransientHttpStatus(value: unknown): boolean {
  return typeof value === 'number' && TRANSIENT_HTTP_STATUS_CODES.has(value)
}

function classifyErrorNode(node: Record<string, unknown>): boolean | null {
  const name = typeof node.name === 'string' ? node.name : ''

  if (name === 'AbortError' || name === 'TimeoutError') return true
  if (typeof node.code === 'string' && TRANSIENT_NETWORK_ERROR_CODES.has(node.code)) return true
  if (typeof node.slackError === 'string' && node.slackError.trim().length > 0) {
    return TRANSIENT_SLACK_ERROR_CODES.has(node.slackError.trim().toLowerCase())
  }
  if (typeof node.message === 'string') {
    const message = node.message.trim().toLowerCase()

    if (TRANSIENT_SLACK_ERROR_CODES.has(message)) return true
  }
  if (isTransientHttpStatus(node.httpStatus)) return true
  if (!(node instanceof AppError)) {
    if (isTransientHttpStatus(node.status) || isTransientHttpStatus(node.statusCode)) return true
  }

  return null
}

/**
 * Strict allowlist for transient Slack `chat.update` delivery failures. Unwraps structured
 * `.cause` chains up to a bounded depth and never treats generic request-failed messages,
 * `TypeError`/`RangeError`, invalid URLs, or Slack permission/token errors as transient.
 */
export function isTransientSlackUpdateError(error: unknown): boolean {
  const seen = new Set<unknown>()
  let current: unknown = error

  for (
    let depth = 0;
    depth <= MAX_ERROR_CAUSE_DEPTH && current && typeof current === 'object';
    depth += 1
  ) {
    if (seen.has(current)) break
    seen.add(current)
    const node = current as Record<string, unknown>
    const verdict = classifyErrorNode(node)

    if (verdict !== null) return verdict
    current = node.cause
  }

  return false
}

const cardQueues = new Map<string, Promise<unknown>>()
const cardProgress = new Map<string, { closed: boolean; maxRevision: number }>()
const MAX_CARD_PROGRESS_ENTRIES = 2000

export type ResolvedSlackBot = { botToken: string; nuphosTeamId: string }

export function slackCardKey(ref: { workspaceId: string; channel: string; ts: string }): string {
  return `${ref.workspaceId}:${ref.channel}:${ref.ts}`
}

export async function runSerializedForCard<T>(
  key: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: { leaseMs?: number; renewIntervalMs?: number; waitBudgetMs?: number; owner?: string },
): Promise<T> {
  const previous = cardQueues.get(key) ?? Promise.resolve()
  let release: (() => void) | undefined
  const current = new Promise<number>((resolve) => {
    release = () => {
      resolve(0)
    }
  })
  const tail = previous.then(() => current)

  cardQueues.set(key, tail)
  await previous
  try {
    return await withDistributedSlackCardLock(key, fn, options)
  } finally {
    release?.()
    if (cardQueues.get(key) === tail) cardQueues.delete(key)
  }
}

export { isSlackCardLockError, withDistributedSlackCardLock } from './slack-decision-lock'
export type { SlackCardLeaseGuard } from './slack-decision-lock'

export function canApplyOpenCardUpdate(key: string, revision: number): boolean {
  const state = cardProgress.get(key)

  if (!state) return true
  if (state.closed) return false

  return revision >= state.maxRevision
}

export function noteCardProgress(key: string, next: { closed?: boolean; revision?: number }): void {
  if (!cardProgress.has(key) && cardProgress.size >= MAX_CARD_PROGRESS_ENTRIES) {
    const oldest = cardProgress.keys().next().value

    if (oldest !== undefined) cardProgress.delete(oldest)
  }
  const prev = cardProgress.get(key) ?? { closed: false, maxRevision: -1 }

  cardProgress.set(key, {
    closed: next.closed ?? prev.closed,
    maxRevision: Math.max(prev.maxRevision, next.revision ?? -1),
  })
}

export function resetCardProgress(key: string): void {
  cardProgress.delete(key)
}

export async function hasActiveSlackTeamAccess(args: {
  botNuphosTeamId: string
  slackWorkspaceId: string
  slackChannelId: string
  threadTeamId: string
  conversationTeamId?: string
}): Promise<boolean> {
  if (args.conversationTeamId && args.conversationTeamId !== args.threadTeamId) return false
  if (args.botNuphosTeamId === args.threadTeamId) return true
  const grant = await getSlackChannelMapping(args.slackWorkspaceId, args.slackChannelId)

  return grant !== null && (grant.enabled as unknown) === true && grant.teamId === args.threadTeamId
}

export async function resolveVerifiedBotForTarget(args: {
  workspaceId: string
  channel: string
  teamId?: string
  conversationTeamId?: string
  botCache?: Map<string, ResolvedSlackBot | null>
}): Promise<ResolvedSlackBot | null> {
  if (!args.teamId) return null
  let bot = args.botCache?.get(args.workspaceId)

  if (bot === undefined) {
    const resolved = await resolveSlackBotForWorkspace(args.workspaceId)

    bot = resolved ? { botToken: resolved.botToken, nuphosTeamId: resolved.nuphosTeamId } : null
    args.botCache?.set(args.workspaceId, bot)
  }
  if (!bot) return null
  const allowed = await hasActiveSlackTeamAccess({
    botNuphosTeamId: bot.nuphosTeamId,
    slackWorkspaceId: args.workspaceId,
    slackChannelId: args.channel,
    threadTeamId: args.teamId,
    conversationTeamId: args.conversationTeamId,
  })

  return allowed ? bot : null
}

export function collectUniqueSlackCardTargets(
  slackWorkspaceId: string,
  teamId: string,
  clickedTarget: { channel: string; ts: string },
  recordedRefs: readonly SlackDecisionMessageRef[],
): { channel: string; ts: string; teamId: string }[] {
  const targets: { channel: string; ts: string; teamId: string }[] = []
  const seen = new Set<string>()
  const pushTarget = (channel: string, ts: string, targetTeamId: string) => {
    const key = `${channel}:${ts}`

    if (seen.has(key)) return
    seen.add(key)
    targets.push({ channel, ts, teamId: targetTeamId })
  }

  pushTarget(clickedTarget.channel, clickedTarget.ts, teamId)
  for (const ref of recordedRefs) {
    if (ref.workspaceId === slackWorkspaceId) {
      pushTarget(ref.channel, ref.ts, ref.teamId ?? teamId)
    }
  }

  return targets
}

export async function tryClickedResponseUrlFallback(args: {
  error: unknown
  lease: SlackCardLeaseGuard
  slackWorkspaceId: string
  channel: string
  teamId: string
  conversationTeamId: string
  requestId: string
  key: string
  fallbackText: string
  blocks: unknown[]
  repliers: InteractionRepliers
}): Promise<'sent' | 'revoked' | 'retry' | 'skip'> {
  if (args.lease.isLost()) return 'retry'
  if (!isTransientSlackUpdateError(args.error)) return 'skip'
  const verifiedBot = await resolveVerifiedBotForTarget({
    workspaceId: args.slackWorkspaceId,
    channel: args.channel,
    teamId: args.teamId,
    conversationTeamId: args.conversationTeamId,
  })

  if (!verifiedBot?.botToken) {
    logEvent('warn', 'slack.decision.response_url_access_revoked', {
      request_id: args.requestId,
      slack_workspace_id: args.slackWorkspaceId,
      slack_channel_id: args.channel,
      team_id: args.teamId,
    })

    return 'revoked'
  }
  if (!(await args.lease.verifyLease()) || args.lease.isLost()) return 'retry'
  try {
    await args.repliers.reply({
      replace_original: true,
      text: args.fallbackText,
      blocks: args.blocks,
    })
  } catch (replyError) {
    logError('slack.decision.response_url_fallback_error', replyError, {
      request_id: args.requestId,
      slack_workspace_id: args.slackWorkspaceId,
      slack_channel_id: args.channel,
    })

    return 'retry'
  }
  if (args.lease.isLost()) return 'retry'
  noteCardProgress(args.key, { closed: true })

  return 'sent'
}
