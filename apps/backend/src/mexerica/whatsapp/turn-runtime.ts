// Where a bot's WhatsApp turn runs: on the runtime its own conversation is pinned to, with the
// account that runtime is signed in to, the same one its other turns use. The owner must still
// reach that runtime, it must run Claude Code, be a registered runtime reached over wss:// or a
// computer reached through the tunnel it holds open, and not have refused its sign-in. Anything
// else refuses the turn, with a reason the owner sees on the number.
import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { authRefusedRuntimes } from '@/lib/claude-code-preview/runtime-auth-refusal'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { isLocalRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'

import type { NumberStore } from './numbers'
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
  /** The tunnel to the owner's computer, checked as any turn of the owner's is. */
  device: (bot: Bot, runtimeId: string) => Promise<{ url: string; authKey: string }>
}

/** A runtime removed or no longer shared reads as missing; any other failure stays a failure. */
export function goneAsNull(error: unknown): null {
  if (error instanceof AppError && error.code === 'runtime_not_found') return null
  throw error
}

/** Records why the turn was refused, or clears it, only on the number this wake was for. */
export function noteTurnRefusal(numbers: Pick<NumberStore, 'updateIf'>) {
  return async (batch: Pick<WakeBatch, 'botId' | 'generation'>, refusal: TurnRefusal | null) => {
    await numbers.updateIf(
      batch.botId,
      { states: ['connected', 'reconnecting'], generation: batch.generation },
      { turnRefusal: refusal ? { reason: refusal, at: new Date() } : null },
    )
  }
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
    requireRuntimeInstance(teamId, runtimeId, ownerId).catch(goneAsNull),
  // The origin removed runtimes registered by address (#6585): none is left to reach over wss://,
  // so a turn is refused as unavailable until it can run on the bot's computer.
  endpoints: () => Promise.resolve([]),
  signInRefused: authRefusedRuntimes,
  device: ({ teamId, ownerId }, runtimeId) =>
    resolveLocalRuntimeEndpoint(teamId, runtimeId, ownerId, 'transport'),
}

/** Why a computer cannot take the turn now: signed out, or offline, removed or not installed. */
function deviceRefusal(error: unknown): TurnRefusal {
  if (!(error instanceof AppError)) throw error
  if (error.code === 'runtime_login_required') return 'runtime_signed_out'

  return 'runtime_unavailable'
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
  if (instance.provider !== 'claude-code') return refused('runtime_not_claude')
  let endpoint: { url: string; authKey: string } | undefined

  if (instance.kind === 'local') {
    try {
      endpoint = await deps.device(bot, pinned.runtimeId)
    } catch (error) {
      return refused(deviceRefusal(error))
    }
    if (!isLocalRuntimeUrl(endpoint.url)) return refused('runtime_transport')
  } else {
    endpoint = (await deps.endpoints(bot.teamId)).find(
      (candidate) => candidate.runtimeId === pinned.runtimeId,
    )
    if (!endpoint) return refused('runtime_unavailable')
    if (!endpoint.url.startsWith('wss://')) return refused('runtime_transport')
  }
  if ((await deps.signInRefused(bot.teamId)).has(pinned.runtimeId))
    return refused('runtime_signed_out')

  return { url: endpoint.url, authKey: endpoint.authKey, runtimeId: pinned.runtimeId }
}
