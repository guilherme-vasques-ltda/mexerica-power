// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { PLAN_TOOL_CALL_PREFIX } from '@/lib/agent/reported-plan'
import { createWorkSteps } from '@/mexerica/work-plan/steps'

import { handlePreviewToolUpdate } from './chat-preview-tool-update'

import type { createPreviewToolLog } from './chat-preview-tool-log'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

/** A step that only shows the agent's checklist: it ran nothing. */
export const isPlanStep = (step: { toolCallId: string }): boolean =>
  step.toolCallId.startsWith(PLAN_TOOL_CALL_PREFIX)

/** Tool steps the agent actually ran, never the checklist it reported. */
export const ranToolCount = (steps: readonly { toolCallId: string }[]): number =>
  steps.filter((step) => !isPlanStep(step)).length

type Update<K extends PreviewAgentUpdate['kind']> = Extract<PreviewAgentUpdate, { kind: K }>

const PLAN_TOOL = 'TodoWrite'

/**
 * Shows the checklist an agent reports for its turn, in the list-call shape the
 * desktop already reads. It goes only through the step log and the stream: it is
 * not a call the agent ran, so it reaches no tool guard, approval or evidence.
 * One step per turn under an id the runtime cannot name, so each report
 * replaces the last and never meets a real call or another turn's list.
 */
export function createPreviewPlanDisplay(
  emit: (frame: Record<string, unknown>) => void,
  log: ReturnType<typeof createPreviewToolLog>,
) {
  const toolCallId = `${PLAN_TOOL_CALL_PREFIX}${randomUUID()}`
  const steps = createWorkSteps()
  let partial: boolean | undefined
  const input = (todos: ReturnType<typeof steps.list>) => ({
    todos,
    ...(partial === undefined ? {} : { partial }),
  })

  return {
    show: (update: Update<'plan'>): string => {
      partial = update.partial
      handlePreviewToolUpdate(emit, log, {
        kind: 'tool',
        toolCallId,
        title: PLAN_TOOL,
        status: 'completed',
        revealed: true,
        rawInput: input(steps.report(update.entries)),
      })

      return toolCallId
    },
    /**
     * Ties a call already in the log to the step it was made for: the agent's own, on a card
     * the person can open. Only the saved list changes here; the next report streams it,
     * with what the call's result proved of the steps it says are done.
     */
    observe: (update: Update<'tool'>): void => {
      const call = log.states.get(update.toolCallId)

      if (!call || call.hidden || call.parentToolUseId) return
      steps.result(update, call.input)
      if (!steps.call(update.toolCallId)) return
      log.record(toolCallId, PLAN_TOOL, input(steps.list()))
    },
  }
}
