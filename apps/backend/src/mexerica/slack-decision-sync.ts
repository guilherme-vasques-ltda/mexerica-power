import { AsyncLocalStorage } from 'node:async_hooks'

import { logError, logEvent } from '@/lib/observability'
import { getSlackChannelMapping } from '@/lib/slack/agent-bot'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import { isTransientSlackUpdateError } from './slack-decision-errors'
import { withDistributedSlackCardLock } from './slack-decision-lock'

import type { SlackCardLeaseGuard } from './slack-decision-lock'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'
import type { ClientSession } from 'mongodb'

export { isTransientSlackUpdateError } from './slack-decision-errors'

const cardQueues = new Map<string, Promise<unknown>>()
const cardProgress = new Map<string, { closed: boolean; maxRevision: number }>()
const heldLocksStore = new AsyncLocalStorage<ReadonlyMap<string, SlackCardLeaseGuard>>()
const MAX_CARD_PROGRESS_ENTRIES = 2000

export type ResolvedSlackBot = { botToken: string; nuphosTeamId: string }
export type CardLockOptions = {
  leaseMs?: number
  renewIntervalMs?: number
  waitBudgetMs?: number
  owner?: string
}

export const slackCardKey = (ref: { workspaceId: string; channel: string; ts: string }) =>
  `${ref.workspaceId}:${ref.channel}:${ref.ts}`
export const slackSessionLockKey = (sessionId: string) => `sess:${sessionId}`
export const slackRequestLockKey = (sessionId: string, requestId: string) =>
  `req:${sessionId}:${requestId}`
export const getHeldRequestLease = (sessionId: string, requestId: string) =>
  heldLocksStore.getStore()?.get(slackRequestLockKey(sessionId, requestId))

export async function runSerializedForCard<T>(
  key: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
): Promise<T> {
  const existing = heldLocksStore.getStore()?.get(key)

  if (existing) return fn(existing)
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
    return await withDistributedSlackCardLock(
      key,
      (lease) => {
        const nextHeld = new Map(heldLocksStore.getStore())

        nextHeld.set(key, lease)

        return heldLocksStore.run(nextHeld, () => fn(lease))
      },
      options,
    )
  } finally {
    release?.()
    if (cardQueues.get(key) === tail) cardQueues.delete(key)
  }
}

export function runSerializedForSession<T>(
  sessionId: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
): Promise<T> {
  return runSerializedForCard(slackSessionLockKey(sessionId), fn, options)
}

export function runSerializedForRequest<T>(
  sessionId: string,
  requestId: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
): Promise<T> {
  return runSerializedForCard(slackRequestLockKey(sessionId, requestId), fn, options)
}

function combineLeaseGuards(leases: readonly SlackCardLeaseGuard[]): SlackCardLeaseGuard {
  const primary = leases.at(-1)

  return {
    lockKey: primary?.lockKey,
    owner: primary?.owner,
    signal: AbortSignal.any(leases.map((lease) => lease.signal)),
    isLost: () => leases.some((lease) => lease.isLost()),
    verifyLease: async () => {
      for (const lease of leases) {
        if (!(await lease.verifyLease())) return false
      }

      return true
    },
    assertOwnedInSession: async (session?: ClientSession) => {
      for (const lease of leases) await lease.assertOwnedInSession(session)
    },
  }
}

export function runSerializedForRequestAndCard<T>(
  sessionId: string,
  requestId: string,
  cardKey: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
): Promise<T> {
  if (!sessionId || !requestId) return runSerializedForCard(cardKey, fn, options)

  return runSerializedForSession(
    sessionId,
    (sessionLease) =>
      runSerializedForRequest(
        sessionId,
        requestId,
        (reqLease) =>
          runSerializedForCard(
            cardKey,
            (cardLease) => fn(combineLeaseGuards([sessionLease, reqLease, cardLease])),
            options,
          ),
        options,
      ),
    options,
  )
}

export { isSlackCardLockError, withDistributedSlackCardLock } from './slack-decision-lock'
export type { SlackCardLeaseGuard } from './slack-decision-lock'

export function canApplyOpenCardUpdate(
  key: string,
  revision: number,
  options?: { liveOpenVerified?: boolean },
): boolean {
  const state = cardProgress.get(key)

  if (!state) return true
  if (state.closed) {
    if (!options?.liveOpenVerified) return false
    cardProgress.delete(key)

    return true
  }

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
