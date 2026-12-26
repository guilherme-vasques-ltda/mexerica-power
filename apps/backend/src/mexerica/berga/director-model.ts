// Runs the stalled-task check on the Director's own model chain: the first model, then each
// reserve in order when one is unavailable or out of its limit. "Same as Berga" is the default.
import { AppError } from '@/lib/errors'

import { classifyCandidate } from './autopilot-classifier'
import { completeViaMexericaAi } from './autopilot-gateway'
import { personalCompletion } from './director-personal'

import type { ClassifierDeps } from './autopilot-classifier'
import type { DiagnosticCandidate } from './autopilot-gate'
import type { PromptAutopilotRule } from './autopilot-rules-policy'
import type { AutopilotClassification } from './autopilot-store'
import type { DirectorModel } from './director-policy'
import type { Scope } from './proposal-store'

export type ClassifyOptions = {
  deadlineAt?: number
  rules?: readonly PromptAutopilotRule[]
  guidance?: string
  singlePass?: boolean
  countPrompt?: (system: string, user: string) => void
}

export type Classify = (
  scope: Scope,
  candidate: DiagnosticCandidate,
  locale: string,
  options: ClassifyOptions & Partial<ClassifierDeps>,
) => Promise<AutopilotClassification>

const unsupported = () =>
  new AppError(
    409,
    'berga_runtime_unsupported',
    'This engine cannot run the Director’s read-only check yet.',
  )

/** How one entry of the chain runs: its gateway route, its runtime defaults, or neither. */
export function modelDeps(
  model: DirectorModel,
  sessionId?: string,
): Partial<ClassifierDeps> | null {
  // A gateway answer that arrived but cannot be used fails the wake: it is never paid twice.
  if (model.engine === 'berga') return { completeViaGateway: personalCompletion(sessionId) }
  if (model.engine === 'mexerica-engine') {
    if (!model.runtimeId) return null

    return {
      completeViaGateway: personalCompletion(sessionId, {
        runtimeId: model.runtimeId,
        model: model.model,
      }),
      resolveRuntime: () => Promise.reject(unsupported()),
    }
  }
  if (model.engine === 'mexerica-ai') {
    return {
      completeViaGateway: (scope, system, user, signal) =>
        completeViaMexericaAi(scope, system, user, signal, {
          strict: true,
          director: true,
          ...(model.model ? { routeId: model.model } : {}),
        }),
      resolveRuntime: () => Promise.reject(unsupported()),
    }
  }
  // Among external programs, only Claude Code proves a session has no tools.
  if (model.engine !== 'claude-code') return null

  return {
    completeViaGateway: () => Promise.resolve(null),
    ...(model.model || model.effort
      ? {
          runtimeDefaults: {
            ...(model.model ? { model: model.model } : {}),
            ...(model.effort ? { effort: model.effort } : {}),
          },
        }
      : {}),
  }
}

/** A failure the next model may not have: the engine is missing, offline, unsupported or out of quota. */
export const fallsThrough = (error: unknown): boolean =>
  error instanceof AppError &&
  (error.code.startsWith('berga_runtime_') || error.status === 429 || error.status === 503)

// Per process and per account. Keep transient outages away from unrelated connections.
const cooling = new Map<string, number>()
const keyOf = (scope: Scope, model: DirectorModel) =>
  JSON.stringify([
    scope.teamId,
    scope.userId,
    model.engine,
    model.engine === 'berga' ? null : model.runtimeId,
    model.engine === 'berga' ? null : model.model,
  ])

function cool(key: string, error: unknown) {
  if (!(error instanceof AppError) || ![429, 503].includes(error.status)) return
  if (cooling.size >= 1000) cooling.delete(cooling.keys().next().value!)
  cooling.set(key, Date.now() + (error.status === 429 ? 300_000 : 60_000))
}

export function classifyWithChain(
  models: readonly DirectorModel[],
  guidance: string,
  classify: Classify = classifyCandidate,
) {
  return async (
    scope: Scope,
    candidate: DiagnosticCandidate,
    locale: string,
    options: ClassifyOptions = {},
  ): Promise<AutopilotClassification> => {
    const attempted = new Set<string>()
    let last: unknown = unsupported()

    for (const model of models) {
      const key = keyOf(scope, model)

      if (attempted.has(key)) continue
      attempted.add(key)
      if ((cooling.get(key) ?? 0) > Date.now()) {
        last = new AppError(503, 'berga_runtime_unavailable', 'Waiting for the model to recover.')
        continue
      }
      cooling.delete(key)
      const deps = modelDeps(model, candidate.sessionId)

      if (!deps) continue
      try {
        // Automatic delivery requires the rule-free baseline before applying owner guidance.
        return await classify(scope, candidate, locale, {
          ...options,
          ...deps,
          guidance,
          singlePass: options.singlePass ?? true,
        })
      } catch (error) {
        if (!fallsThrough(error)) throw error
        cool(key, error)
        last = error
      }
    }
    throw last
  }
}
