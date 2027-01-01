// Whose AI and computer answer (MEP-2716): always the sender's own, and only one that can prove a
// session with no tools. Never a computer a teammate shares, an account someone else signed in, or
// an AI of the team.
import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { MEXERICA_AI_PROVIDER } from '@/mexerica/pi-mexerica-ai'

import type { TalkScope } from './access'
import type { TalkRunState } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

export type TalkAi =
  | { state: Extract<TalkRunState, 'no_ai' | 'no_computer' | 'unsupported_ai'> }
  | { provider: OpenAbProvider; endpoint: TeamRuntimeEndpoint; model?: string }

/** The engines whose tool-less session the server can check before it sends any text. */
export const TALK_ENGINES: readonly OpenAbProvider[] = ['claude-code', 'pi']

export const talkAiDeps = {
  runtimes: (teamId: string, userId: string) => listOwnLocalRuntimes(teamId, userId),
  endpoint: (teamId: string, runtimeId: string, userId: string) =>
    resolveLocalRuntimeEndpoint(teamId, runtimeId, userId, 'transport'),
}
export type TalkAiDeps = typeof talkAiDeps

export const ownRuntime = ({ local }: LocalRuntimeInstance, userId: string) =>
  !local.shared &&
  local.ownerUserId === userId &&
  (local.addedBy?.userId ?? userId) === userId &&
  (local.signedInBy?.userId ?? userId) === userId

/** The AIs of the person's latest conversations, most recent first. */
async function recentRuntimes({ userId, teamId }: TalkScope) {
  const recent = await agentConversations()
    .find(
      { userId, teamId, runtimeId: { $exists: true }, botTopicOf: { $exists: false } },
      { projection: { runtimeId: 1 } },
    )
    .sort({ lastActiveAt: -1 })
    .limit(20)
    .toArray()

  return recent.flatMap((one) => one.runtimeId ?? [])
}

/** The one an Agent is placed on, or for the project's Agent the person's usual one. */
async function candidates(
  scope: TalkScope,
  own: LocalRuntimeInstance[],
  agent: AgentConversation | null,
) {
  if (agent) return own.filter((one) => one.id === agent.runtimeId)
  const recent = await recentRuntimes(scope)
  const rank = (id: string) => (recent.includes(id) ? recent.indexOf(id) : recent.length)

  return own.toSorted((a, b) => rank(a.id) - rank(b.id))
}

const modelOf = (conversation: AgentConversation | null) =>
  conversation
    ? (storedPick(liveAttachment(conversation) ?? undefined).model ??
      conversation.initialSessionConfig?.model)
    : undefined

/** IA do Mexerica is the server's own account. */
const serverPays = (model: string | undefined) =>
  model?.startsWith(`${MEXERICA_AI_PROVIDER}/`) === true

/**
 * Left to choose, Pi may pick a model another account pays for. So it gets one the person picked on
 * this computer, or it does not run.
 */
async function piModel({ userId, teamId }: TalkScope, runtimeId: string) {
  const used = await agentConversations()
    .find({ userId, teamId, runtimeId, agentRuntime: 'pi' })
    .sort({ lastActiveAt: -1 })
    .limit(20)
    .toArray()

  return used.map(modelOf).find((model) => model && model !== 'default' && !serverPays(model))
}

/** What to ask of one of the person's AIs, or nothing when it has no model of their own. */
async function choiceFor(
  scope: TalkScope,
  runtime: LocalRuntimeInstance,
  picked: string | undefined,
) {
  if (runtime.provider !== 'pi') return { model: picked }
  const model = picked && picked !== 'default' ? picked : await piModel(scope, runtime.id)

  return model ? { model } : null
}

async function reach(
  scope: TalkScope,
  runtime: LocalRuntimeInstance,
  model: string | undefined,
  deps: TalkAiDeps,
): Promise<TalkAi> {
  try {
    const endpoint = await deps.endpoint(scope.teamId, runtime.id, scope.userId)

    return { provider: runtime.provider, endpoint, ...(model ? { model } : {}) }
  } catch (error) {
    if (!(error instanceof AppError)) throw error

    return { state: error.code === 'runtime_login_required' ? 'no_ai' : 'no_computer' }
  }
}

export async function senderAi(
  scope: TalkScope,
  agent: AgentConversation | null,
  deps: TalkAiDeps = talkAiDeps,
): Promise<TalkAi> {
  const model = modelOf(agent)

  if (agent?.agentRuntime && !TALK_ENGINES.includes(agent.agentRuntime))
    return { state: 'unsupported_ai' }
  if (serverPays(model)) return { state: 'unsupported_ai' }
  const own = (await deps.runtimes(scope.teamId, scope.userId)).filter((one) =>
    ownRuntime(one, scope.userId),
  )
  const theirs = await candidates(scope, own, agent)
  const able = theirs.filter((one) => TALK_ENGINES.includes(one.provider))

  if (!able.length) return { state: theirs.length ? 'unsupported_ai' : 'no_ai' }
  const signedIn = able.filter((one) => one.local.signedIn !== false)

  if (!signedIn.length) return { state: 'no_ai' }
  const online = signedIn.filter((one) => one.local.online)

  if (!online.length) return { state: 'no_computer' }
  for (const runtime of online) {
    const choice = await choiceFor(scope, runtime, model)

    if (choice) return reach(scope, runtime, choice.model, deps)
  }

  return { state: 'no_ai' }
}
