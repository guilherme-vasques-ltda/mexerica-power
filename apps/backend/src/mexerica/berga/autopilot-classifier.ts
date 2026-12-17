// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { AppError } from '@/lib/errors'

import {
  autopilotTimeoutError,
  completeViaMexericaAi,
  gatewayOrNull,
  normalizeRuntimeError,
  raceDeadline,
  runBestEffort,
} from './autopilot-gateway'
import {
  buildClassifierPrompt,
  clampRuleClassification,
  CLASSIFIER_SYSTEM_PROMPT,
  parseClassification,
} from './autopilot-prompt'
import { filterSafePromptRules } from './autopilot-rules-policy'
import { denyAllPermissions, TOOLLESS_TURN_ENV, toollessTurnRuntime } from './autopilot-toolless'
import { findBerga } from './identity'

import type { DiagnosticCandidate } from './autopilot-gate'
import type { PromptAutopilotRule } from './autopilot-rules-policy'
import type { AutopilotClassification } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

export {
  buildClassifierPrompt,
  CLASSIFIER_SYSTEM_PROMPT,
  normalizeRuntimeError,
  parseClassification,
}

export const MAX_OUTPUT_CHARS = 16_384
export {
  denyAllPermissions,
  TOOLLESS_TURN_ENV,
  TOOLLESS_TURN_MARK,
  toollessTurnRuntime,
} from './autopilot-toolless'

const PER_CANDIDATE_MAX_MS = 25_000
const CONNECT_TIMEOUT_MS = 10_000
const CALL_TIMEOUT_MS = 12_000
const CLOSE_SESSION_TIMEOUT_MS = 2_000
const MIN_REMAINING_MS = 500

export type ResolvedClassifierRuntime = { endpoint: TeamRuntimeEndpoint; provider: string }
export type ClassifierClient = Pick<
  OpenAbAcpClient,
  'initialize' | 'createSession' | 'prompt' | 'cancel' | 'closeSession' | 'close'
>
export type ClassifierDeps = {
  now: () => Date
  completeViaGateway: (
    s: Scope,
    sys: string,
    user: string,
    sig: AbortSignal,
  ) => Promise<string | null>
  resolveRuntime: (scope: Scope) => Promise<ResolvedClassifierRuntime>
  connect: (endpoint: TeamRuntimeEndpoint, budgetMs: number) => Promise<ClassifierClient>
  /** Model and effort for the runtime session; the runtime's own defaults when absent. */
  runtimeDefaults?: RuntimeDefaults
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

const defaultDeps: ClassifierDeps = {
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

async function runAcpClassification(
  client: ClassifierClient,
  provider: 'claude-code',
  prompt: string,
  remaining: () => number,
  defaults?: RuntimeDefaults,
): Promise<AutopilotClassification> {
  let sessionId: string | undefined

  try {
    const init = await raceDeadline(() => client.initialize(), remaining())

    if (!toollessTurnRuntime(init)) throw runtimeUnsupported()
    const created = await raceDeadline(
      () =>
        client.createSession('/workspace', [], CLASSIFIER_SYSTEM_PROMPT, {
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
          prompt,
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

    if (state.overflowed) throw new Error('Classifier output exceeded size limit')
    if (stopReason !== undefined && stopReason !== 'end_turn')
      throw new Error(`Classifier stopped abnormally: ${stopReason}`)
    const parsed = parseClassification(state.output)

    if (!parsed) throw new Error('Classifier returned invalid JSON')

    return parsed
  } finally {
    if (sessionId) {
      const id = sessionId

      await runBestEffort(() => client.closeSession(id), CLOSE_SESSION_TIMEOUT_MS, remaining())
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
  const parsed = parseClassification(text)

  if (!parsed) throw new Error('Classifier returned invalid JSON')

  return parsed
}

async function runSinglePass(
  deps: ClassifierDeps,
  scope: Scope,
  prompt: string,
  remaining: () => number,
): Promise<AutopilotClassification> {
  if (remaining() < MIN_REMAINING_MS) throw autopilotTimeoutError()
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

    return await runAcpClassification(
      client,
      target.provider,
      prompt,
      remaining,
      deps.runtimeDefaults,
    )
  } catch (error) {
    throw normalizeRuntimeError(error) ?? error
  }
}

/** Without a rule-free baseline to clamp against, owner text can never make a nudge high-confidence. */
const capConfidence = (result: AutopilotClassification): AutopilotClassification =>
  result.verdict === 'nudge' && result.confidence === 'high'
    ? { ...result, confidence: 'medium' }
    : result

/** Runs ephemeral, strictly tool-less classification under an absolute deadline with server-side rule clamping. */
export async function classifyCandidate(
  scope: Scope,
  candidate: DiagnosticCandidate,
  locale: string,
  overrides: Partial<ClassifierDeps> & {
    deadlineAt?: number
    rules?: readonly PromptAutopilotRule[]
    guidance?: string
    /** One model call: rules and guidance go in the same pass, and a nudge stays below high. */
    singlePass?: boolean
  } = {},
): Promise<AutopilotClassification> {
  const deps: ClassifierDeps = { ...defaultDeps, ...overrides }
  const nowMs = () => deps.now().getTime()
  const maxAt = nowMs() + PER_CANDIDATE_MAX_MS
  const deadlineAt = Math.min(overrides.deadlineAt ?? maxAt, maxAt)
  const remaining = () => deadlineAt - nowMs()
  const safeRules = filterSafePromptRules(overrides.rules)

  if (overrides.singlePass) {
    const prompt = buildClassifierPrompt(candidate, locale, safeRules, overrides.guidance)

    return capConfidence(await runSinglePass(deps, scope, prompt, remaining))
  }
  const basePrompt = buildClassifierPrompt(candidate, locale)
  const baseline = await runSinglePass(deps, scope, basePrompt, remaining)

  if ((!safeRules.length && !overrides.guidance) || baseline.verdict !== 'nudge') return baseline
  const rulePrompt = buildClassifierPrompt(candidate, locale, safeRules, overrides.guidance)

  return clampRuleClassification(baseline, await runSinglePass(deps, scope, rulePrompt, remaining))
}
