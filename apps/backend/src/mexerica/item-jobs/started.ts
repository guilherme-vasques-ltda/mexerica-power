// MEP-1783: whether an item's job may have begun. The server stores a job's first message before it
// calls the agent, so a job with nothing stored, no session, no queue and no turn did nothing. In
// doubt the item waits for the person: it is neither repeated nor taken as handled.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  hasPendingUserMessage,
  hasPendingUserMessages,
  tryRedis,
} from '@/lib/agent/pending-messages'
import { hasActiveAgentRunForSession, localSessionHasWork } from '@/lib/agent/run-admission'
import { redisEnabled } from '@/lib/redis'

import type { JobReport, TriggerItem } from './item'

/** `made`: the job is known to have existed, so one that is gone was deleted and tells nothing. */
type Job = { jobId: string; userId: string; made: boolean }

/** Whether the job left a trace of having run: a stored message, a session with its agent, or its deletion. */
export async function leftTrace(jobId: string): Promise<boolean> {
  const [message, job] = await Promise.all([
    agentMessages().findOne({ sessionId: jobId }, { projection: { _id: 1 } }),
    agentConversations().findOne(
      { sessionId: jobId },
      { projection: { _id: 0, claudeCodePreview: 1 } },
    ),
  ])

  return message !== null || (job ? job.claudeCodePreview !== undefined : true)
}

/**
 * Whether the job ran, runs or is about to: `yes` only on a sign of it, `no` only when nothing could
 * have run. What cannot be told is `unknown`, and waits for the person.
 */
export async function jobBegan({ jobId, userId, made }: Job): Promise<'yes' | 'no' | 'unknown'> {
  if (localSessionHasWork(userId, jobId)) return 'yes'
  // Without the shared store, another server's queue and turns cannot be seen.
  const seesAll = async () => !redisEnabled() || (await tryRedis((c) => c.ping())) !== null

  if ((await seesAll()) && (await hasActiveAgentRunForSession(userId, jobId))) return 'yes'
  if (await hasPendingUserMessages(userId, jobId)) return 'yes'
  if (await hasPendingUserMessage(userId, jobId, `delegation-${jobId}`)) return 'yes'
  // After the queue, since a queued message leaves it only to be stored.
  if (await agentMessages().findOne({ sessionId: jobId }, { projection: { _id: 1 } })) return 'yes'
  const job = await agentConversations().findOne(
    { sessionId: jobId },
    { projection: { _id: 0, claudeCodePreview: 1 } },
  )

  // A job that was never made has no queue or turn to look for.
  if (!job) return made ? 'unknown' : 'no'

  // Asked again: a store that stopped answering meanwhile made the queue look empty.
  return job.claudeCodePreview === undefined && (await seesAll()) ? 'no' : 'unknown'
}

/** How the jobs of these items ended, as they reported it. */
export async function jobReports(rows: readonly (TriggerItem | null)[]) {
  const ids = rows.flatMap((row) => row?.jobId ?? [])
  const jobs = ids.length
    ? await agentConversations()
        .find({ sessionId: { $in: ids } }, { projection: { sessionId: 1, taskReport: 1 } })
        .toArray()
    : []

  return new Map<string, JobReport>(
    jobs.flatMap((job) => (job.taskReport ? [[job.sessionId, job.taskReport.status]] : [])),
  )
}
