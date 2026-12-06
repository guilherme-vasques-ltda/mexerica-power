// Where a bot's WhatsApp turn runs: on the runtime its own conversation is pinned to, with the
// account that runtime is signed in to, the same one its other turns use. The owner must still
// reach that runtime, it must run Claude Code, be a registered runtime reached over wss:// (never a
// person's own computer), and not have refused its sign-in. Anything else refuses the turn, with
// a reason the owner sees on the number.
import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { authRefusedRuntimes } from '@/lib/claude-code-preview/runtime-auth-refusal'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { resolveTeamRuntimeEndpoints } from '@/lib/claude-code-preview/runtime-registry'

import type { WakeBatch } from './wake-worker'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

export const TURN_REFUSALS = [
  'bot_gone',
  'runtime_unpinned',
  'runtime_unavailable',
  'runtime_not_claude',
  'runtime_device',
  'runtime_transport',
  'runtime_signed_out',
  'runtime_outdated',
] as const
export type TurnRefusal = (typeof TURN_REFUSALS)[number]

export type TurnRuntime = { url: string; authKey: string; runtimeId: string }

type Bot = Pick<WakeBatch, 'botId' | 'teamId' | 'ownerId'>

export type TurnRuntimeDeps = {
  pinnedRuntime: (bot: Bot) => Promise<{ live: boolean; runtimeId?: string }>
  instance: (bot: Bot, runtimeId: string) => Promise<RuntimeInstance | null>
  endpoints: (teamId: string) => Promise<{ url: string; authKey: string; runtimeId?: string }[]>
  signInRefused: (teamId: string) => Promise<Set<string>>
}

const defaultDeps: TurnRuntimeDeps = {
  pinnedRuntime: async ({ botId, ownerId, teamId }) => {
    const conversation = await getConversation(botId, ownerId, teamId)

    return {
      live: isLiveBotOf(conversation, ownerId, teamId),
      runtimeId: conversation?.runtimeId ?? undefined,
    }
  },
  instance: ({ teamId, ownerId }, runtimeId) =>
    requireRuntimeInstance(teamId, runtimeId, ownerId).catch(() => null),
  endpoints: (teamId) => resolveTeamRuntimeEndpoints(teamId, 'claude-code'),
  signInRefused: authRefusedRuntimes,
}

const refused = (reason: TurnRefusal) => ({ refused: reason })

/** The bot's own runtime for this turn, or why the turn may not run. */
export async function botTurnRuntime(
  bot: Bot,
  deps: TurnRuntimeDeps = defaultDeps,
): Promise<TurnRuntime | { refused: TurnRefusal }> {
  const pinned = await deps.pinnedRuntime(bot)

  if (!pinned.live) return refused('bot_gone')
  if (!pinned.runtimeId) return refused('runtime_unpinned')
  const instance = await deps.instance(bot, pinned.runtimeId)

  if (!instance || instance.status !== 'active') return refused('runtime_unavailable')
  if (instance.kind === 'local') return refused('runtime_device')
  if (instance.provider !== 'claude-code') return refused('runtime_not_claude')
  const endpoint = (await deps.endpoints(bot.teamId)).find(
    (candidate) => candidate.runtimeId === pinned.runtimeId,
  )

  if (!endpoint) return refused('runtime_unavailable')
  if (!endpoint.url.startsWith('wss://')) return refused('runtime_transport')
  if ((await deps.signInRefused(bot.teamId)).has(pinned.runtimeId))
    return refused('runtime_signed_out')

  return { url: endpoint.url, authKey: endpoint.authKey, runtimeId: pinned.runtimeId }
}
