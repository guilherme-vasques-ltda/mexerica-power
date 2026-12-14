// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { AppError } from '@/lib/errors'

import {
  autopilotTimeoutError,
  completeViaMexericaAi,
  normalizeRuntimeError,
  raceDeadline,
  runBestEffort,
} from './autopilot-gateway'
import {
  buildClassifierPrompt,
  CLASSIFIER_SYSTEM_PROMPT,
  parseClassification,
} from './autopilot-prompt'
import { findBerga } from './identity'

import type { DiagnosticCandidate } from './autopilot-gate'
import type { PromptAutopilotRule } from './autopilot-rules-policy'
import type { AutopilotClassification } from './autopilot-store'
import type { Scope } from './proposal-store'
import type {
  OpenAbPermissionOutcome,
  OpenAbPermissionRequest,
} from '@/lib/claude-code-preview/openab-acp-session'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

export { buildClassifierPrompt, CLASSIFIER_SYSTEM_PROMPT, parseClassification }
export { normalizeRuntimeError }

export const MAX_OUTPUT_CHARS = 16_384
export const TOOLLESS_TURN_MARK = 'mexerica-toolless-turn.1'
export const TOOLLESS_TURN_ENV = 'MEXERICA_TOOLLESS_TURN'

const PER_CANDIDATE_MAX_MS = 25_000
const CONNECT_TIMEOUT_MS = 10_000
const CALL_TIMEOUT_MS = 12_000
const CLOSE_SESSION_TIMEOUT_MS = 2_000
const MIN_REMAINING_MS = 500

/** Denies every tool permission request so the isolated classifier can never act. */
export function denyAllPermissions(
  request: OpenAbPermissionRequest,
): Promise<OpenAbPermissionOutcome> {
  const reject = request.options.find(
    (option) => option.kind === 'reject_once' || option.kind === 'reject_always',
  )

  return Promise.resolve(
    reject
      ? { outcome: { outcome: 'selected', optionId: reject.optionId } }
      : { outcome: { outcome: 'cancelled' } },
  )
}

/** Verifies the runtime reports permission relay, HTTP session metadata forwarding, and Claude's hard tool-less profile mark. */
export function toollessTurnRuntime(init: Record<string, unknown>): boolean {
  const caps = init.agentCapabilities as
    { _meta?: Record<string, unknown>; mcpCapabilities?: { http?: unknown } } | undefined
  const adapter = caps?._meta?.['dev.openab/adapterVersion']

  return (
    caps?._meta?.['dev.openab/permissionRelay'] === true &&
    caps.mcpCapabilities?.http === true &&
    typeof adapter === 'string' &&
    adapter.startsWith('claude-agent-acp@') &&
    adapter.split('+').includes(TOOLLESS_TURN_MARK)
  )
}

export type ResolvedClassifierRuntime = { endpoint: TeamRuntimeEndpoint; provider: string }

export type ClassifierClient = Pick<
  OpenAbAcpClient,
  'initialize' | 'createSession' | 'prompt' | 'cancel' | 'closeSession' | 'close'
>

export type ClassifierDeps = {
  now: () => Date
  completeViaGateway: (
    scope: Scope,
    systemPrompt: string,
    userPrompt: string,
    signal: AbortSignal,
  ) => Promise<string | null>
  resolveRuntime: (scope: Scope) => Promise<ResolvedClassifierRuntime>
  connect: (endpoint: TeamRuntimeEndpoint, budgetMs: number) => Promise<ClassifierClient>
}

const runtimeUnsupported = () =>
  new AppError(
    409,
    'berga_runtime_unsupported',
    'Berga Autopilot requires IA do Mexerica or an updated Claude Code runtime with tool-less isolation.',
  )

async function liveResolveRuntime(scope: Scope): Promise<ResolvedClassifierRuntime> {
  const { resolveConversationChatRuntime } =
    await import('@/lib/claude-code-preview/conversation-chat-route')
  const berga = await findBerga(scope)

  try {
    const resolved = await resolveConversationChatRuntime(scope.teamId, berga, {
      userId: scope.userId,
      ownerUserId: scope.userId,
      purpose: 'transport',
    })

    return { endpoint: resolved.endpoint, provider: resolved.runtime }
  } catch (error) {
    throw normalizeRuntimeError(error) ?? error
  }
}

const liveConnect = (endpoint: TeamRuntimeEndpoint, budgetMs: number): Promise<ClassifierClient> =>
  OpenAbAcpClient.connect({
    url: endpoint.url,
    tunnelUrl: endpoint.tunnelUrl,
    authKey: endpoint.authKey,
    connectTimeoutMs: Math.min(CONNECT_TIMEOUT_MS, budgetMs),
    callTimeoutMs: Math.min(CALL_TIMEOUT_MS, budgetMs),
    promptTimeoutMs: budgetMs,
  })

const defaultDeps: ClassifierDeps = {
  now: () => new Date(),
  completeViaGateway: completeViaMexericaAi,
  resolveRuntime: liveResolveRuntime,
  connect: liveConnect,
}

async function runAcpClassification(
  client: ClassifierClient,
  provider: 'claude-code',
  prompt: string,
  remaining: () => number,
): Promise<AutopilotClassification> {
  let sessionId: string | undefined

  try {
    const init = await raceDeadline(() => client.initialize(), remaining())

    if (!toollessTurnRuntime(init)) {
      throw runtimeUnsupported()
    }
    const created = await raceDeadline(
      () =>
        client.createSession('/workspace', [], CLASSIFIER_SYSTEM_PROMPT, {
          provider,
          env: { [TOOLLESS_TURN_ENV]: '1' },
        }),
      remaining(),
      {
        onLateResolve: (late) => {
          void runBestEffort(() => client.closeSession(late.sessionId), CLOSE_SESSION_TIMEOUT_MS, 0)
        },
      },
    )

    sessionId = created.sessionId
    const activeSessionId = created.sessionId
    const state = { output: '', overflowed: false }
    const result = await raceDeadline(
      () =>
        client.prompt(
          activeSessionId,
          prompt,
          (delta) => {
            if (state.overflowed) return
            if (state.output.length + delta.length > MAX_OUTPUT_CHARS) {
              state.overflowed = true
              client.cancel(activeSessionId)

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
          client.cancel(activeSessionId)
        },
      },
    )
    const stopReason = typeof result.stopReason === 'string' ? result.stopReason : undefined

    if (state.overflowed) throw new Error('Classifier output exceeded size limit')
    if (stopReason !== undefined && stopReason !== 'end_turn')
      throw new Error(`Classifier stopped abnormally: ${stopReason}`)
    const parsed = parseClassification(state.output)

    if (!parsed) throw new Error('Classifier returned invalid JSON')

    return parsed
  } finally {
    if (sessionId) {
      const closingId = sessionId

      await runBestEffort(
        () => client.closeSession(closingId),
        CLOSE_SESSION_TIMEOUT_MS,
        remaining(),
      )
    }
    client.close()
  }
}

async function tryGateway(
  deps: ClassifierDeps,
  scope: Scope,
  prompt: string,
  remainingMs: number,
): Promise<AutopilotClassification | null> {
  const controller = new AbortController()
  const text = await raceDeadline(
    () =>
      deps
        .completeViaGateway(scope, CLASSIFIER_SYSTEM_PROMPT, prompt, controller.signal)
        .catch(() => null),
    remainingMs,
    {
      onTimeout: () => {
        controller.abort()
      },
    },
  )

  if (controller.signal.aborted) throw autopilotTimeoutError()
  if (text === null) return null
  const parsed = parseClassification(text)

  if (!parsed) throw new Error('Classifier returned invalid JSON')

  return parsed
}

/** Runs one ephemeral, strictly tool-less classification under an absolute wall-clock deadline. */
export async function classifyCandidate(
  scope: Scope,
  candidate: DiagnosticCandidate,
  locale: string,
  overrides: Partial<ClassifierDeps> & {
    deadlineAt?: number
    rules?: readonly PromptAutopilotRule[]
  } = {},
): Promise<AutopilotClassification> {
  const deps: ClassifierDeps = { ...defaultDeps, ...overrides }
  const nowMs = () => deps.now().getTime()
  const deadlineAt = Math.min(
    overrides.deadlineAt ?? nowMs() + PER_CANDIDATE_MAX_MS,
    nowMs() + PER_CANDIDATE_MAX_MS,
  )
  const remaining = () => deadlineAt - nowMs()

  if (remaining() < MIN_REMAINING_MS) throw autopilotTimeoutError()
  const prompt = buildClassifierPrompt(candidate, locale, overrides.rules)
  const gatewayResult = await tryGateway(deps, scope, prompt, remaining())

  if (gatewayResult) return gatewayResult
  const resolveBudget = remaining()

  if (resolveBudget < MIN_REMAINING_MS) throw autopilotTimeoutError()
  try {
    const target = await raceDeadline(() => deps.resolveRuntime(scope), resolveBudget)

    if (target.provider !== 'claude-code') throw runtimeUnsupported()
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

    return await runAcpClassification(client, target.provider, prompt, remaining)
  } catch (error) {
    throw normalizeRuntimeError(error) ?? error
  }
}
