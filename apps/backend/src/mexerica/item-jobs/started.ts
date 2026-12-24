// MEP-1783: whether an item's job may have begun. The server stores a job's first message before it
// calls the agent, so a job with nothing stored, no session, no queue and no turn did nothing. Any
// doubt counts as begun: what may have had an effect is never repeated without the person.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  hasPendingUserMessage,
  hasPendingUserMessages,
  tryRedis,
} from '@/lib/agent/pending-messages'
import { hasActiveAgentRunForSession, localSessionHasWork } from '@/lib/agent/run-admission'
import { redisEnabled } from '@/lib/redis'

/** `made`: the job is known to have existed, so one that is gone was deleted and tells nothing. */
type Job = { jobId: string; userId: string; made: boolean }

/** Whether the job left a trace of having run: a stored message, or a session with its agent. */
export async function leftTrace({ jobId, made }: Omit<Job, 'userId'>): Promise<boolean> {
  const [message, job] = await Promise.all([
    agentMessages().findOne({ sessionId: jobId }, { projection: { _id: 1 } }),
    agentConversations().findOne(
      { sessionId: jobId },
      { projection: { _id: 0, claudeCodePreview: 1 } },
    ),
  ])

  return message !== null || (job ? job.claudeCodePreview !== undefined : made)
}

/** Whether the job ran, runs or is about to. */
export async function mayHaveStarted({ jobId, userId, made }: Job): Promise<boolean> {
  // Without the shared store, another server's queue and turns cannot be seen.
  if (redisEnabled() && (await tryRedis((c) => c.ping())) === null) return true
  if (localSessionHasWork(userId, jobId)) return true
  if (await hasActiveAgentRunForSession(userId, jobId)) return true
  if (await hasPendingUserMessages(userId, jobId)) return true
  if (await hasPendingUserMessage(userId, jobId, `delegation-${jobId}`)) return true

  // Last, since a queued message leaves the queue only to be stored.
  return leftTrace({ jobId, made })
}
