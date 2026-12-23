import { AppError } from '@/lib/errors'
import { redactSecrets } from '@/lib/secrets/scan'

import { completeViaMexericaAi } from '../berga/autopilot-gateway'
import { toollessAnswer, toollessDeps } from '../toolless-answer'
import { cutNotice } from './cut-copy'

import {
  CHECK_SYSTEM,
  checkPrompt,
  EXPLAIN_MAX_TOKENS,
  EXPLAIN_SYSTEM,
  explainPrompt,
  isCut,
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
async function withoutSecrets(value: unknown): Promise<unknown> {
  if (typeof value === 'string') return (await redactSecrets(value)).redacted
  if (Array.isArray(value)) return Promise.all(value.map(withoutSecrets))
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    await Promise.all(
      Object.entries(value).map(
        async ([key, child]) => [key, await withoutSecrets(child)] as const,
      ),
    ),
  )
}

/** The action as one text. Read again whole: a field's name is what tells some keys. */
const actionText = async (action: ExplainedAction) =>
  (await redactSecrets(JSON.stringify(await withoutSecrets(action)))).redacted

/** The action in plain words, checked. Throws when no AI can write it or the check does not pass. */
export async function explainAction(
  scope: Scope,
  request: { action: ExplainedAction; locale: string; attempt: number; budgetMs: number },
  overrides: Partial<ToollessDeps> = {},
): Promise<string> {
  const deps = { ...live, ...overrides }
  const deadlineAt = deps.now().getTime() + request.budgetMs
  const remaining = () => deadlineAt - deps.now().getTime()

  try {
    const action = await actionText(request.action)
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

    return isCut(request.action, action) ? `${text}\n\n${cutNotice(request.locale)}` : text
  } catch (error) {
    // Without the cause: a model's error may quote the action, and this one is logged.
    if (error instanceof AppError && NO_MODEL.has(error.code))
      throw new AppError(409, 'approval_explain_no_model', 'No connected AI can explain this')
    throw new AppError(502, 'approval_explain_failed', 'The explanation could not be made')
  }
}
