import { workExecutionSchema } from './contract'

import type { LastTurn, WorkExecution, WorkRequest } from './contract'

/**
 * For whoever may already read the conversation. Runtime ids stay on the server: a computer's
 * carries its owner and device, so a reader gets only the label `runtimeLabel` already shows.
 */
export function workExecutionOf(request: unknown, turn: unknown): WorkExecution | undefined {
  if (!request && !turn) return
  const asked = request as WorkRequest | undefined
  const last = turn as LastTurn | undefined
  const view = workExecutionSchema.safeParse({
    ...(asked && {
      asked: {
        at: new Date(asked.at).toISOString(),
        agentChosen: asked.agentChosen,
        runtimeLabel: asked.runtimeLabel,
        model: asked.model,
        effort: asked.effort,
        fast: asked.fast,
      },
    }),
    ...(last && {
      lastTurn: {
        at: new Date(last.at).toISOString(),
        ended: last.ended,
        runtimeLabel: last.runtimeLabel,
        models: last.models,
        modelSource: last.modelSource,
        comparison: last.comparison,
        repicked: last.repicked,
      },
    }),
  })

  return view.success ? view.data : undefined
}
