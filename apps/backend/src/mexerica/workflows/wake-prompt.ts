// A short report for the model alone. Stored messages, reminders and queue entries keep their text.
import { ObjectId } from 'mongodb'

import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { reminders } from '@/lib/agent/reminders'
import { logError } from '@/lib/observability'
import { alarmId } from '@/mexerica/todo-policy/continuation'

import { MAX_RUNNING_PER_TEAM } from './policy'
import { failureForWake } from './retry-context'
import { lastFailureBlock } from './stage-prompt'
import { stepRoom } from './step-bot'
import { workflowRuns } from './store'
import { stageReminderKey } from './withdraw'

type Wake = { id: string; metadata?: unknown }

/** Authorize carried and directly dispatched alarms alike just before prompting. */
export async function workflowFailureLead(
  messages: Wake[],
  room: { teamId?: string; userId: string; sessionId: string },
): Promise<string> {
  const candidates = messages.flatMap((message) => {
    const metadata = parseMessageMetadata(message.metadata)
    const id = metadata && alarmId({ metadata })

    return id && message.id === `reminder-task-${id}` ? [new ObjectId(id)] : []
  })
  const { teamId } = room

  if (candidates.length === 0 || !teamId) return ''

  try {
    const rows = await reminders()
      .find({
        ...room,
        _id: { $in: candidates },
        kind: 'alarm',
        dedupeKey: { $regex: '^wf-' },
      })
      .toArray()
    const reports: string[] = []

    for (const row of rows) {
      const runId = /^wf-([a-f0-9]{24}):/u.exec(row.dedupeKey ?? '')?.[1]

      if (!runId) continue
      const run = await workflowRuns().findOne({
        _id: new ObjectId(runId),
        teamId,
        status: 'running',
        retryContext: { $exists: true },
      })
      const key = run?.pendingEffectKey

      if (!run || !key || row.dedupeKey !== stageReminderKey(key)) continue
      const target = stepRoom(run)

      if (target.userId !== room.userId || target.sessionId !== room.sessionId) continue
      const report = await failureForWake(run)

      if (!report) continue
      reports.push(lastFailureBlock(key, report))
      if (reports.length === MAX_RUNNING_PER_TEAM) break
    }

    return reports.join('\n\n')
  } catch (error) {
    logError('mexerica.workflow.wake_context_failed', error)

    return ''
  }
}
