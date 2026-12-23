// Workflows (MEP-1389): real dispatch for agent steps and notice stages. Agent steps schedule one
// reminder per effect key in the workflow's own conversation; notices land there without a turn.
import { appendConversationMessages } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { createReminder } from '@/lib/agent/reminders'
import { AppError } from '@/lib/errors'
import { BRAND_NAME } from '@/mexerica/brand'

import { MAX_STAGE_PROMPT, stagePrompt } from './policy'
import { defaultStageRunners } from './ports'
import { previousOutputOf, setAsideNotes } from './recover'
import { onlyOwnerReads } from './repair/audience'
import { stageReminderKey } from './withdraw'

import type { StageRunners } from './ports'

const REMINDER_DELAY_MS = 5_000

export function workflowStageRunners(): StageRunners {
  return {
    agentStep: async (run, stage, effectKey) => {
      const sessionId = run.definitionSnapshot.sessionId
      const userId = run.definitionSnapshot.createdBy
      const previousOutput = previousOutputOf(run)
      const notes = setAsideNotes(run, run.definitionSnapshot.stages)
      const dueAt = new Date(Date.now() + REMINDER_DELAY_MS).toISOString()

      // It may have been shared since the start, while the run waited for its turn.
      if (run.repair && !(await onlyOwnerReads({ teamId: run.teamId, userId, sessionId })))
        return { outcome: 'block', reason: 'conversation_shared' }

      try {
        await createReminder({
          userId,
          teamId: run.teamId,
          callerSessionId: sessionId,
          kind: 'alarm',
          dedupeKey: stageReminderKey(effectKey),
          dueAt,
          maxText: MAX_STAGE_PROMPT,
          text: stagePrompt({
            runId: run._id.toHexString(),
            effectKey,
            title: stage.title,
            instructions: stage.instructions,
            ...(run.input === undefined ? {} : { input: run.input }),
            ...(previousOutput === undefined ? {} : { previousOutput }),
            ...(run.guidance === undefined ? {} : { guidance: run.guidance }),
            ...(notes === undefined ? {} : { notes }),
          }),
        })
      } catch (error) {
        if (error instanceof AppError && (error.status === 404 || error.code === 'not_found'))
          return { outcome: 'block', reason: 'conversation_missing' }
        throw error
      }

      return { started: true }
    },
    gateCheck: defaultStageRunners.gateCheck,
    repairAction: defaultStageRunners.repairAction,
    notify: async (run, stage, effectKey) => {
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
