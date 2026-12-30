import { HANDED_OVER_NOTE, previousOutputOf, setAsideNotes } from './recover'
import { renderStagePrompt } from './stage-prompt'
import { handedBot } from './step-bot'

import type { StageDef } from './policy'
import type { WorkflowRun } from './store'

type PromptRun = Pick<
  WorkflowRun,
  | '_id'
  | 'definitionSnapshot'
  | 'stageIndex'
  | 'stepBots'
  | 'setAside'
  | 'input'
  | 'lastOutput'
  | 'lastOutputStage'
> & { guidance?: string | null | undefined }

/** Builds both the Bot's prompt and the portions the person can preview before sending. */
export function workflowStagePrompt(
  run: PromptRun,
  stage: Extract<StageDef, { kind: 'agent_step' }>,
  effectKey: string,
) {
  const previousOutput = previousOutputOf(run)
  const notes = [
    ...(handedBot(run) ? [HANDED_OVER_NOTE] : []),
    setAsideNotes(run, run.definitionSnapshot.stages) ?? '',
  ]
    .join(' ')
    .trim()
  const prompt = renderStagePrompt({
    runId: run._id.toHexString(),
    effectKey,
    title: stage.title,
    instructions: stage.instructions,
    ...(run.input === undefined ? {} : { input: run.input }),
    ...(previousOutput === undefined ? {} : { previousOutput }),
    ...(run.guidance ? { guidance: run.guidance } : {}),
    ...(notes ? { notes } : {}),
  })

  if (run.lastOutput?.trim() && previousOutput === undefined)
    return { ...prompt, previousOutput: { state: 'omitted' } as const }

  return prompt
}
