// Whether something still needs a computer from Mexerica, so it must not pause now: a queued
// message, a reply being prepared, a schedule about to fire, and what each of its agents says of
// itself (a turn, an approval someone has to give, a task left running). What cannot be read
// counts as work, as boxBusy does before a pause.
import { agentConversations } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { readPendingUserMessages } from '@/lib/agent/pending-queue'
import { localSessionHasWork } from '@/lib/agent/run-admission'
import { activeRunKey, activeRunReservationKey } from '@/lib/agent/run-store/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { hostAgents } from '@/lib/claude-code-preview/box-update'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { AppError } from '@/lib/errors'
import { redisEnabled, withRedis } from '@/lib/redis'
import { nextFireAt } from '@/mexerica/trigger-box-prewake'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AgentDevice } from '@/lib/agent/devices/store'

export type Work = 'queue' | 'turn' | 'approval' | 'task' | 'schedule' | 'unknown'

type Session = Pick<AgentConversation, 'userId' | 'sessionId' | 'lastActiveAt' | 'approvalCards'>

/** Pausing right before a schedule only to wake for it saves nothing and may delay it. */
const SCHEDULE_SOON_MS = 5 * 60_000
const ASK_TIMEOUT_MS = 5_000
const TASK_OVER = new Set(['completed', 'failed', 'cancelled', 'stopped'])

/** The conversations placed on this computer. */
const sessionsOn = ({ userId, deviceId }: AgentDevice): Promise<Session[]> =>
  agentConversations()
    .find(onDevice(userId, deviceId), {
      projection: {
        _id: 0,
        userId: 1,
        sessionId: 1,
        lastActiveAt: 1,
        'approvalCards.status': 1,
      },
    })
    .toArray()

/**
 * An agent waiting for an answer right now. Once its wait timed out the answer comes as a new
 * message, which wakes the computer, so the card alone does not keep it on.
 */
const awaitsApproval = ({ approvalCards }: Session) =>
  approvalCards?.some(({ status }) => status === 'waiting')

async function running(sessions: Session[]): Promise<Work | undefined> {
  if (sessions.some(({ userId, sessionId }) => localSessionHasWork(userId, sessionId)))
    return 'turn'
  if (!redisEnabled() || sessions.length === 0) return undefined
  const keys = sessions.flatMap(({ userId, sessionId }) => [
    activeRunKey(userId, sessionId),
    activeRunReservationKey(userId, sessionId),
  ])
  const found = await withRedis((c) => c.exists(...keys))

  if (typeof found !== 'number') return 'unknown'

  return found > 0 ? 'turn' : undefined
}

async function queued(sessions: Session[]): Promise<Work | undefined> {
  const queues = await Promise.all(
    sessions.map(({ userId, sessionId }) => readPendingUserMessages(userId, sessionId)),
  )

  if (queues.some((queue) => queue === null)) return 'unknown'

  return queues.some((queue) => queue?.length) ? 'queue' : undefined
}

/**
 * What the server itself holds for this computer, which needs no answer from the machine. With
 * `since`, also a turn that started after it, even one that already ended.
 */
export async function heldWork(device: AgentDevice, since?: Date): Promise<Work | undefined> {
  const sessions = await sessionsOn(device)

  if (since && sessions.some(({ lastActiveAt }) => lastActiveAt && lastActiveAt >= since))
    return 'turn'

  const turn = await running(sessions)

  if (turn) return turn

  return sessions.some(awaitsApproval) ? 'approval' : queued(sessions)
}

async function scheduledSoon(device: AgentDevice, now: number): Promise<boolean> {
  const sessions = await sessionsOn(device)
  const triggers = await agentTriggers()
    .find({
      teamId: device.box?.teamId ?? device.cloudWork?.teamId,
      enabled: true,
      triggerType: 'cron',
      targetSessionId: { $in: sessions.map(({ sessionId }) => sessionId) },
    })
    .toArray()

  return triggers.some(({ _id, cronExpression, timeZone }) => {
    const next =
      _id && cronExpression
        ? nextFireAt({ triggerId: _id.toHexString(), cronExpression, timeZone }, new Date(now))
        : undefined

    return next !== undefined && next.getTime() - now <= SCHEDULE_SOON_MS
  })
}

type Snapshot = {
  state?: string
  requests?: unknown[]
  tools?: unknown[]
  asyncTasks?: Record<string, { state?: string }> | null
  automation?: { running?: boolean; pending?: unknown[] } | null
}

/** What an agent's own list of sessions says is going on; a session put to sleep has nothing. */
export function workIn(inventory: Record<string, unknown>): Work | undefined {
  if (!Array.isArray(inventory.sessions)) return 'unknown'
  const live = (inventory.sessions as Snapshot[]).filter(
    ({ state }) => state !== 'dormant' && state !== 'interrupted',
  )

  if (live.some(({ requests }) => requests?.length)) return 'approval'
  if (live.some(({ state }) => state === 'active')) return 'turn'

  return live.some(
    ({ tools, asyncTasks, automation }) =>
      Boolean(tools?.length) ||
      Object.values(asyncTasks ?? {}).some(({ state }) => !TASK_OVER.has(state ?? '')) ||
      automation?.running === true ||
      Boolean(automation?.pending?.length),
  )
    ? 'task'
    : undefined
}

/** An agent that is not installed there runs nothing. */
const absent = (error: unknown) =>
  error instanceof AppError && error.code === 'runtime_not_installed'

async function agentWork(teamId: string, runtimeId: string, userId: string) {
  let client: OpenAbAcpClient | undefined

  try {
    const endpoint = await resolveLocalRuntimeEndpoint(teamId, runtimeId, userId, 'control')

    client = await OpenAbAcpClient.connect({
      ...endpoint,
      connectTimeoutMs: ASK_TIMEOUT_MS,
      callTimeoutMs: ASK_TIMEOUT_MS,
    })
    await client.initialize()

    return workIn(await client.getRuntimeExecutionState())
  } catch (error) {
    return absent(error) ? undefined : 'unknown'
  } finally {
    client?.close()
  }
}

/** The first reason found to keep the computer on; undefined when nothing needs it. */
export async function boxWork(device: AgentDevice, now: number): Promise<Work | undefined> {
  const held = await heldWork(device)

  if (held) return held
  if (await scheduledSoon(device, now)) return 'schedule'
  const { userId, deviceId, box, cloudWork } = device
  const teamId = box?.teamId ?? cloudWork?.teamId
  const status = (await runtimePresenceStore().get(userId, deviceId))?.status

  // With its host away there is no agent to ask; the sweep counts the time since then instead.
  if (!teamId || !status) return cloudWork ? 'unknown' : undefined
  for (const runtimeId of hostAgents({ userId, deviceId }, status)) {
    const work = await agentWork(teamId, runtimeId, userId)

    if (work) return work
  }

  return undefined
}
