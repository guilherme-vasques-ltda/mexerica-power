// A cloud computer asleep with work that was not handed over. The provider keeps its disk for 14 days
// after it was last on. One whose files were kept as it was put to sleep goes just short of that, a
// day after its person was told, and its work goes on elsewhere from them; what was installed on it is
// lost. One whose files were not never goes by itself: its person is told, at once when keeping them
// failed and again a day before the provider's days run out. Turned on again, all of it counts anew. A
// deleted Agent's computer speaks through a Task that is there, and its day begins once its person
// archived them all.
import { createHash } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { botDeletions } from '../bot-deletion/store'

import { isBase } from './base-work'
import { endAsleep } from './deliver'
import { closeEndingCards } from './ending-notice'
import { isKept, readsBack } from './kept'
import { finished, leftTasks } from './left-behind'
import { lastSpans, openSpanOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'
import type { EndingKind } from './ending-card'
import type { CloudWorkSpan } from './spans'

/** Two hours short of the provider's 14 days. */
export const ASLEEP_MS = (14 * 24 - 2) * 60 * 60_000

const TOLD_BEFORE_MS = 24 * 60 * 60_000

/** Whether it was turned on again after its files could not be kept. */
export const usedSince = (at: Date, on: CloudWorkSpan | null) => on !== null && on.from > at

/** The Task whose card speaks for it. */
const toldIn = ({ notice, unkept }: CloudMachine) => notice?.tasks[0] ?? unkept?.told?.[0]

/** The Tasks that may be told of the computer, the one to tell first, and whether its person is done
 * with them all. */
async function tasksOf(row: CloudMachine, workId: string) {
  const deletion = await botDeletions().findOne({ sessionIds: workId })

  if (!deletion) return { ids: [workId], done: false }
  const all = await leftTasks(row, workId, deletion.sessionIds)
  const open = all.filter((task) => !finished(task))
  // Whoever was told already stays the one, and an archived Task only when there is no other.
  const rank = ({ sessionId, archivedAt }: (typeof all)[0]) =>
    toldIn(row) === sessionId ? 0 : archivedAt ? 2 : 1

  return {
    ids: (open.length ? open : all)
      .toSorted((a, b) => rank(a) - rank(b))
      .map(({ sessionId }) => sessionId),
    done: !open.length,
  }
}

export const toTell = async (row: CloudMachine): Promise<string[]> =>
  row.workId ? (await tasksOf(row, row.workId)).ids : []

/** Whether what was said named them all, in the one that speaks for them now. */
export const named = (said: string[] | undefined, tasks: string[]) =>
  said !== undefined && said[0] === tasks[0] && tasks.every((task) => said.includes(task))

/** The package made as it was put to sleep, if it holds all that is there. */
async function savedOf({ _id, workId, teamId, userId }: CloudMachine, deps: CloudWorkDeps) {
  const row = await deps.lifecycle.machines.find(_id)
  const { tried } = await lastSpans(_id)

  return workId && row?.saved && row.saved.span === tried?._id
    ? { owner: { workId, teamId, userId }, ...row.saved }
    : null
}

/** Its disk goes, once all of it was read back from where it is kept; if it is not there any more, its
 * person is told as of one never kept. */
async function endSaved(row: CloudMachine, deps: CloudWorkDeps): Promise<boolean> {
  const { machines } = deps.lifecycle
  let lost = false
  const ended = await endAsleep(row, deps, async () => {
    const saved = await savedOf(row, deps)

    lost = saved !== null && !(await readsBack(saved.owner, saved.sha256))

    return saved !== null && !lost
  })

  if (lost) {
    await machines.setUnkept(row._id, { at: deps.now() })
    await machines.clearSaved(row._id)
  }

  return ended
}

async function check(row: CloudMachine, workId: string, deps: CloudWorkDeps): Promise<void> {
  const { _id, teamId, userId, unkept, notice } = row
  const { machines } = deps.lifecycle

  const { ids: tasks, done } = await tasksOf(row, workId)
  const sessionId = tasks[0]

  if (!sessionId) return
  const before = toldIn(row)
  /** What was said no longer holds. */
  const settle = async () => {
    for (const task of new Set([...tasks, ...(before ? [before] : [])]))
      await closeEndingCards(task)
    await machines.clearTold(_id)
  }
  const tell = async (kind: EndingKind, key: string, until?: Date) => {
    const rows = await agentConversations()
      .find({ sessionId: { $in: tasks } }, { projection: { sessionId: 1, title: 1 } })
      .toArray()
    const all = createHash('sha256').update(tasks.join()).digest('hex').slice(0, 8)

    // One told before, and archived since, no longer holds the question.
    if (before && before !== sessionId) await closeEndingCards(before)
    await deps.tellEnding({
      kind,
      userId,
      teamId,
      sessionId,
      names: tasks.flatMap((id) => rows.find((row) => row.sessionId === id)?.title ?? []),
      // One that names other Tasks is another notice.
      key: `${_id}-${key}-${all}`,
      ...(until ? { until } : {}),
    })
  }
  const open = await openSpanOf(_id)

  if (open) {
    if (open.readyAt && (unkept || notice)) await settle()

    return
  }
  const { on, tried } = await lastSpans(_id)
  const end = (on?.to ?? row.createdAt).getTime() + ASLEEP_MS
  const now = deps.now().getTime()
  const last = now >= end - TOLD_BEFORE_MS
  const saved = await savedOf(row, deps)

  if (saved && (await isKept(saved.owner, saved.sha256))) {
    if (!done && !last) {
      if (unkept || notice) await settle()

      return
    }
    if (notice?.span === saved.span && notice.done === done && named(notice.tasks, tasks)) {
      if (notice.until.getTime() > now || !(await endSaved(row, deps))) return
      await closeEndingCards(sessionId)
      logEvent('info', 'mexerica.cloud_work.expired', { team_id: teamId, cloud_machine_id: _id })

      return
    }
    const until = new Date(Math.max(done ? 0 : end, now + TOLD_BEFORE_MS))

    // Told first: with no notice kept, nothing goes, and the next minute tells it again.
    await tell('idle', `${saved.span.slice(0, 8)}${done ? '-done' : ''}`, until)
    await machines.clearTold(_id)
    await machines.setNotice(_id, { span: saved.span, until, tasks, done })

    return
  }
  // What was said of an earlier use, or without naming a Task that is there now, no longer counts.
  const failed = unkept && !usedSince(unkept.at, on) ? unkept : undefined

  if (!failed && !last) return
  if (failed && named(failed.told, tasks) && (!last || failed.last)) return
  const at = failed?.at ?? tried?.to ?? row.createdAt

  await tell('unkept', `${String(at.getTime())}${last ? '-last' : ''}`)
  await machines.clearTold(_id)
  await machines.setUnkept(_id, { at, told: tasks, ...(last ? { last } : {}) })
}

/** Each on its own: one that cannot be read now is left as it is. */
export async function checkUndelivered(rows: CloudMachine[], deps: CloudWorkDeps): Promise<void> {
  for (const row of rows) {
    if (!row.workId || isBase(row) || !row.deviceId || row.endingAt) continue
    await check(row, row.workId, deps).catch((error: unknown) => {
      logError('mexerica.cloud_work.undelivered_failed', error, {
        team_id: row.teamId,
        cloud_machine_id: row._id,
      })
    })
  }
}
