import { getSlackChannelMapping } from '@/lib/slack/agent-bot'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

const cardQueues = new Map<string, Promise<unknown>>()
const cardProgress = new Map<string, { closed: boolean; maxRevision: number }>()
const MAX_CARD_PROGRESS_ENTRIES = 2000

export type ResolvedSlackBot = { botToken: string; nuphosTeamId: string }

export function slackCardKey(ref: { workspaceId: string; channel: string; ts: string }): string {
  return `${ref.workspaceId}:${ref.channel}:${ref.ts}`
}

export async function runSerializedForCard<T>(key: string, fn: () => Promise<T>): Promise<T> {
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
    return await fn()
  } finally {
    release?.()
    if (cardQueues.get(key) === tail) cardQueues.delete(key)
  }
}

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
    closed: prev.closed || Boolean(next.closed),
    maxRevision: Math.max(prev.maxRevision, next.revision ?? -1),
  })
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

  return grant?.teamId === args.threadTeamId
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
