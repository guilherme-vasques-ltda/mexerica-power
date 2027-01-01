// The cloud computer of a deleted Agent. Its Tasks outlive it and may work there, so the computer
// stays until the person archives the last of them. They are told then, and it goes a day later with
// its disk, unless one is brought back. Anything else that archives a Task is not their word.
import { agentConversations } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { logError } from '@/lib/observability'

import { botDeletions } from '../bot-deletion/store'

import { endCloudWork } from './computer'
import { cloudDeviceId } from './device'
import { closeEndingCards } from './ending-notice'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'

export const TOLD_BEFORE_MS = 24 * 60 * 60_000

type Task = Pick<AgentConversation, 'sessionId' | 'title' | 'archivedAt' | 'archiveLog'>

const finished = ({ archivedAt, archiveLog }: Task) =>
  archivedAt !== undefined && archiveLog?.at(-1)?.source === 'user'

/** Who works on the computer, or moved off it: a move leaves the files there until it is archived. */
function tasksOn(userId: string, deviceId: string, sessionIds: string[]): Promise<Task[]> {
  const { $or: here } = onDevice(userId, deviceId)
  const left = here.map(({ runtimeId }) => ({
    userId,
    'archiveHomePendingEpochs.runtimeId': runtimeId,
  }))

  return agentConversations()
    .find(
      { $or: [...here, ...left], sessionId: { $nin: sessionIds } },
      { projection: { sessionId: 1, title: 1, archivedAt: 1, archiveLog: 1 } },
    )
    .sort({ archivedAt: -1 })
    .toArray()
}

async function check(row: CloudMachine, workId: string, deps: CloudWorkDeps): Promise<void> {
  const { teamId, userId } = row
  const owner = { workId, teamId, userId }
  const { machines } = deps.lifecycle
  const deletion = await botDeletions().findOne({ sessionIds: workId })

  if (!deletion) return
  const here = await tasksOn(userId, cloudDeviceId(owner), deletion.sessionIds)
  const told = row.lastTask
  // Archived, a moved Task no longer points here, and brought back it still has its files here.
  const moved =
    told && !here.some(({ sessionId }) => sessionId === told)
      ? await agentConversations().findOne({ sessionId: told })
      : null
  const tasks = moved ? [...here, moved] : here
  const last = tasks[0]

  if (!tasks.every(finished)) {
    if (row.expiresAt) {
      await machines.clearExpiresAt(row._id)
      if (row.lastTask) await closeEndingCards(row.lastTask)
    }
    await machines.setLastTask(row._id, tasks.find((task) => !finished(task))!.sessionId)

    return
  }
  if (!last) return endCloudWork(owner, deps)
  if (row.expiresAt) return
  await machines.setLastTask(row._id, last.sessionId)
  // Told first: a server that stops in between tells them again, never ends it unsaid.
  const until = new Date(deps.now().getTime() + TOLD_BEFORE_MS)

  await deps.tellEnding({
    userId,
    teamId,
    sessionId: last.sessionId,
    name: last.title,
    key: `${row._id}-${String(last.archivedAt?.getTime() ?? 0)}`,
    until,
  })
  await machines.setExpiresAt(row._id, until)
}

/** Runs before the expired ones are ended, so a Task brought back in time keeps its computer. */
export async function checkLeftBehind(rows: CloudMachine[], deps: CloudWorkDeps): Promise<void> {
  for (const row of rows) {
    if (!row.workId || row.endingAt) continue
    await check(row, row.workId, deps).catch((error: unknown) => {
      logError('mexerica.cloud_work.left_behind_failed', error, {
        team_id: row.teamId,
        cloud_machine_id: row._id,
      })
    })
  }
}
