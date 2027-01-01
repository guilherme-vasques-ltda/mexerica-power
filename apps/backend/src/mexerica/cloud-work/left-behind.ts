// The cloud computer of a deleted Agent. Its Tasks outlive it and may work there, so the computer
// stays until the person archives the last of them. They are told then, and it goes a day later with
// its disk, unless one is brought back. Anything else that archives a Task is not their word.
import { agentConversations } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { logError } from '@/lib/observability'

import { wasDeletedWithBot } from '../bot-deletion/store'

import { endCloudWork } from './computer'
import { cloudDeviceId } from './device'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'

export const TOLD_BEFORE_MS = 24 * 60 * 60_000

type Task = Pick<AgentConversation, 'sessionId' | 'title' | 'archivedAt' | 'archiveLog'>

const finished = ({ archivedAt, archiveLog }: Task) =>
  archivedAt !== undefined && archiveLog?.at(-1)?.source === 'user'

async function check(row: CloudMachine, workId: string, deps: CloudWorkDeps): Promise<void> {
  const { teamId, userId } = row
  const owner = { workId, teamId, userId }
  const { machines } = deps.lifecycle

  if (!(await wasDeletedWithBot(workId))) return
  const tasks: Task[] = await agentConversations()
    .find(onDevice(userId, cloudDeviceId(owner)), {
      projection: { sessionId: 1, title: 1, archivedAt: 1, archiveLog: 1 },
    })
    .sort({ archivedAt: -1 })
    .toArray()
  const [last] = tasks

  if (!last) await endCloudWork(owner, deps)
  else if (!tasks.every(finished)) {
    if (row.expiresAt) await machines.clearExpiresAt(row._id)
  } else if (!row.expiresAt) {
    // Told first: a server that stops in between tells them again, never ends it unsaid.
    await deps.tellEnding({ userId, teamId, sessionId: last.sessionId, name: last.title })
    await machines.setExpiresAt(row._id, new Date(deps.now().getTime() + TOLD_BEFORE_MS))
  }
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
