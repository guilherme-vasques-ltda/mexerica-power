import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { completeViaMexericaAi } from '../berga/autopilot-gateway'
import { toollessAnswer, toollessDeps } from '../toolless-answer'

import {
  CHECK_SYSTEM,
  checkPrompt,
  EXPLAIN_MAX_TOKENS,
  EXPLAIN_SYSTEM,
  explainPrompt,
  readCheck,
  readExplanation,
} from './prompt'

import type { Scope } from '../berga/proposal-store'
import type { ToollessDeps } from '../toolless-answer'
import type { ExplainedAction } from './prompt'

/** Without an AI to ask, asking again does not help. */
const NO_MODEL = new Set([
  'berga_runtime_unsupported',
  'berga_runtime_required',
  'berga_runtime_offline',
  'berga_runtime_login_required',
])

const live: ToollessDeps = {
  ...toollessDeps,
  completeViaGateway: (scope, system, prompt, signal) =>
    completeViaMexericaAi(scope, system, prompt, signal, {
      strict: true,
      maxTokens: EXPLAIN_MAX_TOKENS,
    }),
}

/** A key in the action stays out of the question. */
const withoutSecrets = (value: unknown): unknown => {
  if (typeof value === 'string') return redactSecretsSync(value)
  if (Array.isArray(value)) return value.map(withoutSecrets)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, withoutSecrets(child)]),
  )
}

/** The action as one text. Read again whole: a field's name is what tells some keys. */
const actionText = (action: ExplainedAction) =>
  redactSecretsSync(JSON.stringify(withoutSecrets(action)))

/** The action in plain words, checked. Throws when no AI can write it or the check does not pass. */
export async function explainAction(
  scope: Scope,
  request: { action: ExplainedAction; locale: string; attempt: number; budgetMs: number },
  overrides: Partial<ToollessDeps> = {},
): Promise<string> {
  const deps = { ...live, ...overrides }
  const action = actionText(request.action)
  const deadlineAt = deps.now().getTime() + request.budgetMs
  const remaining = () => deadlineAt - deps.now().getTime()

  try {
    const text = await toollessAnswer(
      deps,
      scope,
      {
        system: EXPLAIN_SYSTEM,
        prompt: explainPrompt(action, request.locale, request.attempt),
        parse: readExplanation,
      },
      remaining,
    )

    await toollessAnswer(
      deps,
      scope,
      { system: CHECK_SYSTEM, prompt: checkPrompt(action, text), parse: readCheck },
      remaining,
    )

    return text
  } catch (error) {
    // Without the cause: a model's error may quote the action, and this one is logged.
    if (error instanceof AppError && NO_MODEL.has(error.code))
      throw new AppError(409, 'approval_explain_no_model', 'No connected AI can explain this')
    throw new AppError(502, 'approval_explain_failed', 'The explanation could not be made')
  }
}
