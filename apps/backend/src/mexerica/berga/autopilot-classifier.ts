// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toollessAnswer, toollessDeps } from '../toolless-answer'

import { normalizeRuntimeError } from './autopilot-gateway'
import {
  buildClassifierPrompt,
  clampRuleClassification,
  CLASSIFIER_SYSTEM_PROMPT,
  parseClassification,
} from './autopilot-prompt'
import { filterSafePromptRules } from './autopilot-rules-policy'

import type { ToollessAsk, ToollessClient, ToollessDeps } from '../toolless-answer'
import type { DiagnosticCandidate } from './autopilot-gate'
import type { PromptAutopilotRule } from './autopilot-rules-policy'
import type { AutopilotClassification } from './autopilot-store'
import type { Scope } from './proposal-store'

export {
  buildClassifierPrompt,
  CLASSIFIER_SYSTEM_PROMPT,
  normalizeRuntimeError,
  parseClassification,
}

export { MAX_OUTPUT_CHARS } from '../toolless-answer'
export {
  denyAllPermissions,
  TOOLLESS_TURN_ENV,
  TOOLLESS_TURN_MARK,
  toollessTurnRuntime,
} from './autopilot-toolless'

const PER_CANDIDATE_MAX_MS = 25_000

export type ClassifierClient = ToollessClient
export type ClassifierDeps = ToollessDeps

const ask = (prompt: string): ToollessAsk<AutopilotClassification> => ({
  system: CLASSIFIER_SYSTEM_PROMPT,
  prompt,
  parse: parseClassification,
})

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
    countPrompt?: (system: string, user: string) => void
  } = {},
): Promise<AutopilotClassification> {
  const deps: ClassifierDeps = { ...toollessDeps, ...overrides }
  const nowMs = () => deps.now().getTime()
  const maxAt = nowMs() + PER_CANDIDATE_MAX_MS
  const deadlineAt = Math.min(overrides.deadlineAt ?? maxAt, maxAt)
  const remaining = () => deadlineAt - nowMs()
  const safeRules = filterSafePromptRules(overrides.rules)

  if (overrides.singlePass) {
    const prompt = buildClassifierPrompt(candidate, locale, safeRules, overrides.guidance)

    overrides.countPrompt?.(CLASSIFIER_SYSTEM_PROMPT, prompt)

    return capConfidence(await toollessAnswer(deps, scope, ask(prompt), remaining))
  }
  const basePrompt = buildClassifierPrompt(candidate, locale)

  overrides.countPrompt?.(CLASSIFIER_SYSTEM_PROMPT, basePrompt)
  const baseline = await toollessAnswer(deps, scope, ask(basePrompt), remaining)

  if ((!safeRules.length && !overrides.guidance) || baseline.verdict !== 'nudge') return baseline
  const rulePrompt = buildClassifierPrompt(candidate, locale, safeRules, overrides.guidance)

  overrides.countPrompt?.(CLASSIFIER_SYSTEM_PROMPT, rulePrompt)

  return clampRuleClassification(
    baseline,
    await toollessAnswer(deps, scope, ask(rulePrompt), remaining),
  )
}
