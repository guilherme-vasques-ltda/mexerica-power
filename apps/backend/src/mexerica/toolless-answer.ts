// Text in, checked answer out, from a model that has no tools and cannot act.
import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { AppError } from '@/lib/errors'

import {
  autopilotTimeoutError,
  completeViaMexericaAi,
  gatewayOrNull,
  normalizeRuntimeError,
  raceDeadline,
  runBestEffort,
} from './berga/autopilot-gateway'
import {
  denyAllPermissions,
  TOOLLESS_TURN_ENV,
  toollessTurnRuntime,
} from './berga/autopilot-toolless'
import { findBerga } from './berga/identity'

import type { Scope } from './berga/proposal-store'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

export const MAX_OUTPUT_CHARS = 16_384
const CONNECT_TIMEOUT_MS = 10_000
const CALL_TIMEOUT_MS = 12_000
const CLOSE_SESSION_TIMEOUT_MS = 2_000
const MIN_REMAINING_MS = 500

export type ToollessRuntime = { endpoint: TeamRuntimeEndpoint; provider: string }
export type ToollessClient = Pick<
  OpenAbAcpClient,
  'initialize' | 'createSession' | 'prompt' | 'cancel' | 'closeSession' | 'close'
>
export type ToollessDeps = {
  now: () => Date
  completeViaGateway: (
    s: Scope,
    sys: string,
    user: string,
    sig: AbortSignal,
  ) => Promise<string | null>
  resolveRuntime: (scope: Scope) => Promise<ToollessRuntime>
  connect: (endpoint: TeamRuntimeEndpoint, budgetMs: number) => Promise<ToollessClient>
  /** Model and effort for the runtime session; the runtime's own defaults when absent. */
  runtimeDefaults?: RuntimeDefaults
}

export type ToollessAsk<T> = {
  system: string
  prompt: string
  /** The checked answer, or null when the text cannot be used. */
  parse: (text: string) => T | null
}

const runtimeUnsupported = () =>
  new AppError(
    409,
    'berga_runtime_unsupported',
    'Berga Autopilot requires IA do Mexerica or an updated Claude Code runtime with tool-less isolation.',
  )

async function liveResolveRuntime(scope: Scope): Promise<ToollessRuntime> {
  const { resolveConversationChatRuntime } =
    await import('@/lib/claude-code-preview/conversation-chat-route')
  const berga = await findBerga(scope)

  try {
    const { endpoint, runtime } = await resolveConversationChatRuntime(scope.teamId, berga, {
      userId: scope.userId,
      ownerUserId: scope.userId,
      purpose: 'transport',
    })

    return { endpoint, provider: runtime }
  } catch (error) {
    throw normalizeRuntimeError(error) ?? error
  }
}

export const toollessDeps: ToollessDeps = {
  now: () => new Date(),
  completeViaGateway: completeViaMexericaAi,
  resolveRuntime: liveResolveRuntime,
  connect: (endpoint, budgetMs) =>
    OpenAbAcpClient.connect({
      url: endpoint.url,
      tunnelUrl: endpoint.tunnelUrl,
      authKey: endpoint.authKey,
      connectTimeoutMs: Math.min(CONNECT_TIMEOUT_MS, budgetMs),
      callTimeoutMs: Math.min(CALL_TIMEOUT_MS, budgetMs),
      promptTimeoutMs: budgetMs,
    }),
}

async function runAcpAnswer<T>(
  client: ToollessClient,
  provider: 'claude-code' | 'pi',
  ask: ToollessAsk<T>,
  remaining: () => number,
  defaults?: RuntimeDefaults,
): Promise<T> {
  let sessionId: string | undefined

  try {
    const init = await raceDeadline(() => client.initialize(), remaining())

    if (!toollessTurnRuntime(init)) throw runtimeUnsupported()
    const created = await raceDeadline(
      () =>
        client.createSession('/workspace', [], ask.system, {
          provider,
          env: { [TOOLLESS_TURN_ENV]: '1' },
          ...(defaults ? { defaults } : {}),
        }),
      remaining(),
      {
        onLateResolve: (late) =>
          void runBestEffort(
            () => client.closeSession(late.sessionId),
            CLOSE_SESSION_TIMEOUT_MS,
            0,
          ),
      },
    )

    sessionId = created.sessionId
    const activeId = created.sessionId
    const state = { output: '', overflowed: false }
    const result = await raceDeadline(
      () =>
        client.prompt(
          activeId,
          ask.prompt,
          (delta) => {
            if (state.overflowed) return
            if (state.output.length + delta.length > MAX_OUTPUT_CHARS) {
              state.overflowed = true
              client.cancel(activeId)

              return
            }
            state.output += delta
          },
          undefined,
          denyAllPermissions,
        ),
      remaining(),
      {
        onTimeout: () => {
          client.cancel(activeId)
        },
      },
    )
    const stopReason = typeof result.stopReason === 'string' ? result.stopReason : undefined

    if (state.overflowed) throw new Error('Tool-less answer exceeded size limit')
    if (stopReason !== undefined && stopReason !== 'end_turn')
      throw new Error(`Tool-less answer stopped abnormally: ${stopReason}`)
    const parsed = ask.parse(redactSignedTokens(state.output))

    if (!parsed) throw new Error('The model returned invalid JSON')

    return parsed
  } finally {
    if (sessionId) {
      const id = sessionId

      await runBestEffort(() => client.closeSession(id), CLOSE_SESSION_TIMEOUT_MS, remaining())
    }
    client.close()
  }
}

async function tryGateway<T>(
  deps: ToollessDeps,
  scope: Scope,
  ask: ToollessAsk<T>,
  remainingMs: number,
): Promise<T | null> {
  const controller = new AbortController()
  const text = await raceDeadline(
    () =>
      deps
        .completeViaGateway(scope, ask.system, ask.prompt, controller.signal)
        .catch(gatewayOrNull),
    remainingMs,
    {
      onTimeout: () => {
        controller.abort()
      },
    },
  )

  if (controller.signal.aborted) throw autopilotTimeoutError()
  if (text === null) return null
  const parsed = ask.parse(text)

  if (!parsed) throw new Error('The model returned invalid JSON')

  return parsed
}

/**
 * One answer from a model that cannot act: IA do Mexerica first, then the person's own Claude or Pi in
 * a session with no tools. Throws when neither can answer or the answer cannot be used.
 */
export async function toollessAnswer<T>(
  deps: ToollessDeps,
  scope: Scope,
  ask: ToollessAsk<T>,
  remaining: () => number,
): Promise<T> {
  if (remaining() < MIN_REMAINING_MS) throw autopilotTimeoutError()
  const gatewayResult = await tryGateway(deps, scope, ask, remaining())

  if (gatewayResult) return gatewayResult
  const resolveBudget = remaining()

  if (resolveBudget < MIN_REMAINING_MS) throw autopilotTimeoutError()
  try {
    const target = await raceDeadline(() => deps.resolveRuntime(scope), resolveBudget)

    if (target.provider !== 'claude-code' && target.provider !== 'pi') throw runtimeUnsupported()
    const connectBudget = remaining()

    if (connectBudget < MIN_REMAINING_MS) throw autopilotTimeoutError()
    const client = await raceDeadline(
      () => deps.connect(target.endpoint, connectBudget),
      connectBudget,
      {
        onLateResolve: (late) => {
          late.close()
        },
      },
    )

    return await runAcpAnswer(client, target.provider, ask, remaining, deps.runtimeDefaults)
  } catch (error) {
    throw normalizeRuntimeError(error) ?? error
  }
}
