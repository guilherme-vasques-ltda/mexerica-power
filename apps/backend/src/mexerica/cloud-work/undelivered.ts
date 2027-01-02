// A cloud computer asleep with work that was not handed over. The provider keeps its disk for 14 days
// after it was last on, so the person is told a day before, and it goes just short of that. When its
// files could not be kept, they are told at once. Turned on again, all of it counts anew. A deleted
// Agent's computer speaks through a Task still open there; with none open, left-behind sees to it.
import { createHash } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { botDeletions } from '../bot-deletion/store'

import { endUnkept } from './deliver'
import { closeEndingCards } from './ending-notice'
import { TOLD_BEFORE_MS, finished, leftTasks } from './left-behind'
import { lastSpans, openSpanOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'
import type { EndingKind } from './ending-card'
import type { CloudWorkSpan } from './spans'

/** Two hours short of the provider's 14 days. */
export const ASLEEP_MS = (14 * 24 - 2) * 60 * 60_000
/** Past those two hours the provider keeps nothing for sure. */
const LATE_MS = 2 * 60 * 60_000

/** Whether it was turned on again after its files could not be kept. */
export const usedSince = (at: Date, on: CloudWorkSpan | null) => on !== null && on.from > at

/** The Tasks that may be told of the computer, the one to tell first. */
export async function toTell(row: CloudMachine, workId = row.workId): Promise<string[]> {
  if (!workId) return []
  const deletion = await botDeletions().findOne({ sessionIds: workId })

  if (!deletion) return [workId]
  const open = (await leftTasks(row, workId, deletion.sessionIds)).filter((task) => !finished(task))
  // Whoever was told already stays the one, and an archived Task only when there is no other.
  const rank = ({ sessionId, archivedAt }: (typeof open)[0]) =>
    [row.notice?.tasks[0], row.unkept?.told?.[0]].includes(sessionId) ? 0 : archivedAt ? 2 : 1

  return open.toSorted((a, b) => rank(a) - rank(b)).map(({ sessionId }) => sessionId)
}

/** Whether what was said named them all, in the one that speaks for them now. */
export const named = (said: string[] | undefined, tasks: string[]) =>
  said !== undefined && said[0] === tasks[0] && tasks.every((task) => said.includes(task))

async function check(row: CloudMachine, workId: string, deps: CloudWorkDeps): Promise<void> {
  const { _id, teamId, userId, unkept, notice } = row
  const { machines } = deps.lifecycle

  const tasks = await toTell(row, workId)
  const sessionId = tasks[0]

  if (!sessionId) return
  const spoken = [notice?.tasks[0], unkept?.told?.[0]].filter((task) => task !== undefined)
  const open = await openSpanOf(_id)

  if (open) {
    if (!open.readyAt || (!unkept && !notice)) return
    for (const task of new Set([...tasks, ...spoken])) await closeEndingCards(task)
    await machines.clearTold(_id)

    return
  }
  const { on, tried } = await lastSpans(_id)
  const used = tried?.to ?? row.createdAt
  const now = deps.now().getTime()

  // What was said of an earlier use, before a start that failed, or without naming a Task that is there
  // now, no longer counts.
  if (notice?.used.getTime() === used.getTime() && named(notice.tasks, tasks)) {
    if (notice.until.getTime() <= now && (await endUnkept(row, deps)))
      logEvent('info', 'mexerica.cloud_work.expired', { team_id: teamId, cloud_machine_id: _id })

    return
  }
  const end = (on?.to ?? row.createdAt).getTime() + ASLEEP_MS
  const tell = async (kind: EndingKind, key: Date, until: Date) => {
    const rows = await agentConversations()
      .find({ sessionId: { $in: tasks } }, { projection: { sessionId: 1, title: 1 } })
      .toArray()
    const names = tasks.flatMap((id) => rows.find((row) => row.sessionId === id)?.title ?? [])
    const all = createHash('sha256').update(tasks.join()).digest('hex').slice(0, 8)

    // One told before, and archived since, no longer holds the question.
    for (const other of spoken) if (other !== sessionId) await closeEndingCards(other)
    await deps.tellEnding({
      kind,
      userId,
      teamId,
      sessionId,
      names,
      // One that names other Tasks is another notice.
      key: `${_id}-${String(key.getTime())}-${all}`,
      until,
      late: kind === 'idle' && until.getTime() > end + LATE_MS,
    })
  }

  // Told first: a server that stops in between tells them again, never ends it unsaid.
  if (now >= end - TOLD_BEFORE_MS) {
    const until = new Date(Math.max(end, now + TOLD_BEFORE_MS))

    await tell('idle', used, until)
    await machines.setNotice(_id, { used, until, tasks })
  } else if (unkept && !named(unkept.told, tasks) && !usedSince(unkept.at, on)) {
    await tell('unkept', unkept.at, new Date(end))
    await machines.setUnkept(_id, { ...unkept, told: tasks })
  }
}

/** Each on its own: one that cannot be read now is left as it is. */
export async function checkUndelivered(rows: CloudMachine[], deps: CloudWorkDeps): Promise<void> {
  for (const row of rows) {
    if (!row.workId || !row.deviceId || row.endingAt) continue
    await check(row, row.workId, deps).catch((error: unknown) => {
      logError('mexerica.cloud_work.undelivered_failed', error, {
        team_id: row.teamId,
        cloud_machine_id: row._id,
      })
    })
  }
}
