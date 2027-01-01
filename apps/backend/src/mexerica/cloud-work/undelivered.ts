// A cloud computer asleep with work that was not handed over. The provider keeps its disk for 14 days
// after it was last on, so the person is told a day before, and it goes just short of that. When its
// files could not be kept, they are told at once. Turned on again, all of it counts anew.
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { botDeletions } from '../bot-deletion/store'

import { endUnkept } from './deliver'
import { closeEndingCards } from './ending-notice'
import { TOLD_BEFORE_MS } from './left-behind'
import { lastSpans, openSpanOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'
import type { EndingKind } from './ending-card'
import type { CloudWorkSpan } from './spans'

/** Two hours short of the provider's 14 days. */
export const ASLEEP_MS = (14 * 24 - 2) * 60 * 60_000

/** Whether it was turned on again after its files could not be kept. */
export const usedSince = (at: Date, on: CloudWorkSpan | null) => on !== null && on.from > at

async function check(row: CloudMachine, sessionId: string, deps: CloudWorkDeps): Promise<void> {
  const { _id, teamId, userId, unkept, notice } = row
  const { machines } = deps.lifecycle

  // A deleted Agent's computer follows its Tasks instead (left-behind).
  if (await botDeletions().findOne({ sessionIds: sessionId })) return
  const open = await openSpanOf(_id)

  if (open) {
    if (!open.readyAt || (!unkept && !notice)) return
    await closeEndingCards(sessionId)
    await machines.clearTold(_id)

    return
  }
  const { on, tried } = await lastSpans(_id)
  const used = tried?.to ?? row.createdAt
  const now = deps.now().getTime()

  // What was said of an earlier use, or before a start that failed, no longer counts.
  if (notice?.used.getTime() === used.getTime()) {
    if (notice.until.getTime() <= now && (await endUnkept(row, deps)))
      logEvent('info', 'mexerica.cloud_work.expired', { team_id: teamId, cloud_machine_id: _id })

    return
  }
  const end = (on?.to ?? row.createdAt).getTime() + ASLEEP_MS
  const tell = async (kind: EndingKind, key: Date, until: Date) => {
    const task = await agentConversations().findOne({ sessionId }, { projection: { title: 1 } })

    await deps.tellEnding({
      kind,
      userId,
      teamId,
      sessionId,
      name: task?.title ?? '',
      key: `${_id}-${String(key.getTime())}`,
      until,
    })
  }

  // Told first: a server that stops in between tells them again, never ends it unsaid.
  if (now >= end - TOLD_BEFORE_MS) {
    const until = new Date(Math.max(end, now + TOLD_BEFORE_MS))

    await tell('idle', used, until)
    await machines.setNotice(_id, { used, until })
  } else if (unkept && !unkept.told && !usedSince(unkept.at, on)) {
    await tell('unkept', unkept.at, new Date(end))
    await machines.setUnkept(_id, { ...unkept, told: true })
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
