// The cloud computer of a deleted Agent. Its Tasks outlive it and may work there, so the computer
// stays until the person archives the last of them. They are told then, and it goes a day later with
// its disk, unless one is brought back. Anything else that archives a Task is not their word.
import { agentConversations } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { logError } from '@/lib/observability'

import { botDeletions } from '../bot-deletion/store'

import { endCloudMachines } from '../box-drivers/lifecycle'

import { endCloudWork } from './computer'
import { cloudDeviceId } from './device'
import { closeEndingCards } from './ending-notice'
import { addKeptTasks, keptOwners, keptTasks } from './kept'
import { openSpanOf } from './spans'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'

export const TOLD_BEFORE_MS = 24 * 60 * 60_000

type Task = Pick<AgentConversation, 'sessionId' | 'title' | 'archivedAt' | 'archiveLog'>

/** Whether its person archived it, which alone says they are done with it. */
export const finished = ({ archivedAt, archiveLog }: Task) =>
  archivedAt !== undefined && archiveLog?.at(-1)?.source === 'user'

/**
 * Who works on the computer, or moved off it: a move leaves the files there. Archived, a moved Task
 * no longer points here, so those already seen are asked for by name.
 */
export function tasksOn(
  { userId, tasks: seen = [] }: Pick<CloudMachine, 'userId' | 'tasks'>,
  deviceId: string,
  erased: string[],
): Promise<Task[]> {
  const { $or: here } = onDevice(userId, deviceId)
  const left = here.map(({ runtimeId }) => ({
    userId,
    'archiveHomePendingEpochs.runtimeId': runtimeId,
  }))

  return agentConversations()
    .find(
      { $or: [...here, ...left, { sessionId: { $in: seen } }], sessionId: { $nin: erased } },
      { projection: { sessionId: 1, title: 1, archivedAt: 1, archiveLog: 1 } },
    )
    .sort({ archivedAt: -1 })
    .toArray()
}

/** Every Task of a deleted Agent's computer, those that only its kept files remember too. */
export async function leftTasks(row: CloudMachine, workId: string, erased: string[]) {
  const { teamId, userId } = row
  const owner = { workId, teamId, userId }
  const seen = [...(row.tasks ?? []), ...(await keptTasks(owner))]

  return tasksOn({ userId, tasks: seen }, cloudDeviceId(owner), erased)
}

async function check(row: CloudMachine, workId: string, deps: CloudWorkDeps): Promise<void> {
  const { teamId, userId } = row
  const owner = { workId, teamId, userId }
  const { machines } = deps.lifecycle
  const deletion = await botDeletions().findOne({ sessionIds: workId })

  if (!deletion) return
  const tasks = await leftTasks(row, workId, deletion.sessionIds)
  const ids = tasks.map(({ sessionId }) => sessionId)
  const last = tasks[0]

  if (ids.some((id) => !row.tasks?.includes(id))) await machines.addTasks(row._id, ids)
  if (!tasks.every(finished)) {
    if (!row.expiresAt) return
    await machines.clearExpiresAt(row._id)
    for (const id of ids) await closeEndingCards(id)

    return
  }
  if (!last) return endCloudWork(owner, deps)
  if (row.expiresAt) {
    // Only here, where its Tasks were just read: what could not be read never ends it.
    if (row.expiresAt <= deps.now() && !(await openSpanOf(row._id)))
      await endCloudMachines(deps.lifecycle, [row])

    return
  }
  // Told first: a server that stops in between tells them again, never ends it unsaid.
  const until = new Date(deps.now().getTime() + TOLD_BEFORE_MS)

  // What was said while a Task was open no longer counts, should one be brought back.
  for (const id of ids) await closeEndingCards(id)
  if (row.unkept) await machines.setUnkept(row._id, { at: row.unkept.at })

  await deps.tellEnding({
    kind: 'left',
    userId,
    teamId,
    sessionId: last.sessionId,
    names: tasks.map(({ title }) => title),
    key: `${row._id}-${String(last.archivedAt?.getTime() ?? 0)}`,
    until,
  })
  await machines.setExpiresAt(row._id, until)
}

/** Files kept of a deleted Agent, whose computer went when its work was delivered: no Task is left. */
export async function dropLeftKept(deps: CloudWorkDeps): Promise<void> {
  for (const { tasks: seen, ...owner } of await keptOwners()) {
    const deletion = await botDeletions().findOne({ sessionIds: owner.workId })
    const tasks = await tasksOn(
      { userId: owner.userId, tasks: seen },
      cloudDeviceId(owner),
      deletion?.sessionIds ?? [],
    )
    const ids = tasks.map(({ sessionId }) => sessionId)

    if (ids.some((id) => !seen.includes(id))) await addKeptTasks(owner, ids)
    if (!deletion || tasks.length || (await deps.lifecycle.machines.findByWork(owner.workId)))
      continue
    await endCloudWork(owner, deps)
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
