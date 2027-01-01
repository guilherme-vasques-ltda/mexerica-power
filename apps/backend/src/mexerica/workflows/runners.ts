// Workflows (MEP-1389): real dispatch for agent steps and notice stages. Agent steps schedule one
// reminder per effect key in the workflow's own conversation; notices land there without a turn.
import { appendConversationMessages } from '@/lib/agent/db'
import { passChrome } from '@/mexerica/chrome-extension/model-lock'
import { systemSender } from '@/lib/agent/message-metadata'
import { createReminder } from '@/lib/agent/reminders'
import { AppError } from '@/lib/errors'
import { BRAND_NAME } from '@/mexerica/brand'

import { preserveStepReads } from './after-read'
import { workflowHasConfirmation } from './confirmation/source'
import { MAX_STAGE_PROMPT } from './policy'
import { defaultStageRunners } from './ports'
import { BOT_MISSING } from './recover'
import { onlyOwnerReads } from './repair/audience'
import { workflowStagePrompt } from './run-prompt'
import { mayRunIn, stepRoom } from './step-bot'
import { stageReminderKey } from './withdraw'

import type { StageRunners } from './ports'
import type { WorkflowRun } from './store'

const REMINDER_DELAY_MS = 5_000

/** The creator wrote the steps; whoever started the run, moved it on or took a step over asked too. */
const onlyCreatorsRequest = (run: WorkflowRun, stepOwner: string) =>
  !run.askedByOthers &&
  [run.startedBy, stepOwner].every((userId) => userId === run.definitionSnapshot.createdBy)

export function workflowStageRunners(): StageRunners {
  return {
    agentStep: async (run, stage, effectKey) => {
      const room = stepRoom(run)
      const { sessionId, userId } = room
      const dueAt = new Date(Date.now() + REMINDER_DELAY_MS).toISOString()

      // It may have been shared since the start, while the run waited for its turn.
      if (run.repair && !(await onlyOwnerReads(room)))
        return { outcome: 'block', reason: 'conversation_shared' }
      // Moved out of the project since, or its owner lost their access to it.
      if (!(await mayRunIn(run.projectId, room))) return { outcome: 'fail', reason: BOT_MISSING }

      await preserveStepReads(run, room)
      // The prompt carries what the steps before it reported.
      await passChrome(
        sessionId,
        run.definitionSnapshot.stages
          .slice(0, run.stageIndex + 1)
          .map((_, stageIndex) => stepRoom({ ...run, stageIndex }).sessionId),
      )
      try {
        await createReminder({
          userId,
          teamId: run.teamId,
          callerSessionId: sessionId,
          kind: 'alarm',
          dedupeKey: stageReminderKey(effectKey),
          dueAt,
          maxText: MAX_STAGE_PROMPT,
          ...(onlyCreatorsRequest(run, userId) ? {} : { askedByOthers: true as const }),
          agentWritten: run.agentWritten === true,
          text: workflowStagePrompt(run, stage, effectKey).text,
        })
      } catch (error) {
        if (error instanceof AppError && (error.status === 404 || error.code === 'not_found'))
          return { outcome: 'fail', reason: BOT_MISSING }
        throw error
      }

      return { started: true }
    },
    gateCheck: defaultStageRunners.gateCheck,
    repairAction: defaultStageRunners.repairAction,
    notify: async (run, stage, effectKey) => {
      if (
        workflowHasConfirmation(run.definitionSnapshot) &&
        !(await mayRunIn(run.projectId, {
          teamId: run.teamId,
          userId: run.definitionSnapshot.createdBy,
          sessionId: run.definitionSnapshot.sessionId,
        }))
      )
        return { outcome: 'block', reason: 'conversation_missing' }
      const saved = await appendConversationMessages({
        sessionId: run.definitionSnapshot.sessionId,
        userId: run.definitionSnapshot.createdBy,
        teamId: run.teamId,
        messages: [
          {
            id: `workflow-notice:${effectKey}`,
            role: 'user',
            parts: [{ type: 'text', text: stage.message }],
            metadata: systemSender('mexerica:workflow', BRAND_NAME),
          },
        ],
      })

      if (!saved) return { outcome: 'block', reason: 'conversation_missing' }

      return { outcome: 'advance' }
    },
  }
}
