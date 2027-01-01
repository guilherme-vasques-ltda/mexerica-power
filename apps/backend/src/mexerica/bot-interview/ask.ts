// One question to the AI a Bot already runs on, in a session that cannot act.
import { liveAttachment } from '@/lib/agent/db/shared'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'

import { normalizeRuntimeError } from '../berga/autopilot-gateway'
import { answersWithoutTools, ownAiAnswer } from '../own-ai-answer'

import type { InterviewFailure } from './store'
import type { ToollessClient } from '../own-ai-answer'
import type { AgentConversation } from '@/lib/agent/db'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

export const ASK_TIMEOUT_MS = 120_000
const ANSWER_CHARS = 48_000

export type InterviewBot = AgentConversation & { teamId: string }
export type Asked = { answer: string } | { failure: InterviewFailure }

/** Whether the Bot's AI has a session without tools; the computer confirms it when asked. */
export const canInterview = (bot: Pick<AgentConversation, 'agentRuntime'>) =>
  answersWithoutTools(bot.agentRuntime ?? 'claude-code')

const FAILURES: Record<string, InterviewFailure> = {
  berga_runtime_login_required: 'sign_in',
  berga_runtime_unsupported: 'unsupported',
  berga_runtime_offline: 'offline',
  berga_runtime_required: 'offline',
}

type AskDeps = {
  resolve: (bot: InterviewBot) => Promise<{
    endpoint: TeamRuntimeEndpoint
    runtime: Parameters<typeof answersWithoutTools>[0]
  }>
  connect: (endpoint: TeamRuntimeEndpoint) => Promise<ToollessClient>
}

const live: AskDeps = {
  resolve: (bot) =>
    resolveConversationChatRuntime(bot.teamId, bot, { userId: bot.userId, purpose: 'transport' }),
  connect: (endpoint) =>
    OpenAbAcpClient.connect({
      ...endpoint,
      callTimeoutMs: 15_000,
      promptTimeoutMs: ASK_TIMEOUT_MS,
    }),
}

export async function askInterview(
  bot: InterviewBot,
  { system, text }: { system: string; text: string },
  signal: AbortSignal,
  deps: AskDeps = live,
): Promise<Asked> {
  let opened = false
  const started = Date.now()

  try {
    const { endpoint, runtime } = await deps.resolve(bot)

    if (!answersWithoutTools(runtime)) return { failure: 'unsupported' }
    const answer = await ownAiAnswer(
      {
        provider: runtime,
        endpoint,
        system,
        text,
        model:
          storedPick(liveAttachment(bot) ?? undefined).model ?? bot.initialSessionConfig?.model,
        scope: { teamId: bot.teamId, sessionId: bot.sessionId },
        payerUserId: bot.userId,
        maxChars: ANSWER_CHARS,
        timeoutMs: ASK_TIMEOUT_MS,
        signal,
      },
      async (target) => {
        const client = await deps.connect(target)

        return {
          initialize: () => client.initialize(),
          // Reached only once the computer proved that this session has no tools.
          createSession: (...args) => {
            opened = true

            return client.createSession(...args)
          },
          prompt: (...args) => client.prompt(...args),
          cancel: (id) => {
            client.cancel(id)
          },
          closeSession: (id) => client.closeSession(id),
          close: () => {
            client.close()
          },
        }
      },
    )

    if (answer) return { answer }
    if (!opened && !signal.aborted) return { failure: 'unsupported' }
  } catch (error) {
    const known = FAILURES[normalizeRuntimeError(error)?.code ?? '']

    if (known) return { failure: known }
  }

  return { failure: Date.now() - started >= ASK_TIMEOUT_MS ? 'timeout' : 'no_answer' }
}
