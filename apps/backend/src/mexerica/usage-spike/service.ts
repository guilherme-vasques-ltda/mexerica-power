// Compares a person's day with their own normal and keeps the day's one notice (MEP-1775).
// It only tells: nothing here stops, pauses or limits a turn.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { logError } from '@/lib/observability'

import { localDay } from '../berga/brief-policy'

import { decideSpike } from './decide'
import { readSpikeRow, saveNotice, saveSpikeChoice, takeCheck } from './store'
import { readTopConversation, readUsageDays } from './usage'

import type { UsageSpike } from './decide'
import type { TopConversation } from './usage'
import type { NuphosTeamRole } from '@/lib/identity/types'

export const usageSpikeCapabilities = () => (config.mexericaUsageSpike ? { usageSpike: 1 } : {})

/** Compares now, unless this team was compared in the last minutes or the day has its notice. */
export async function checkUsageSpike(userId: string, teamId: string, now = new Date()) {
  const row = await takeCheck(userId, teamId, now)

  if (!row?.timeZone) return
  const day = localDay(now, row.timeZone)

  if (row.notice && row.notice.day >= day) return
  const spike = decideSpike(
    await readUsageDays({ userId, teamId, timeZone: row.timeZone }, now),
    day,
  )

  if (spike) await saveNotice(userId, { ...spike, teamId, day, shown: false })
}

/** After a turn's usage is stored. Never awaited, and a failure is only logged. */
export function noteUsageRecorded(
  turn: { teamId: string; userId: string; actorUserId?: string },
  check: typeof checkUsageSpike = checkUsageSpike,
): void {
  const person = turn.actorUserId ?? turn.userId

  if (!config.mexericaUsageSpike || !ObjectId.isValid(person)) return
  void Promise.resolve()
    .then(() => check(person, turn.teamId))
    .catch((error: unknown) => {
      logError('mexerica.usage_spike.check_failed', error, { team_id: turn.teamId })
    })
}

export type UsageSpikeView = {
  enabled: boolean
  notice:
    (UsageSpike & { day: string; shown: boolean; conversation: TopConversation | null }) | null
}

/** What the person's app shows: their switch, and today's notice while it is still today. */
export async function readUsageSpike(
  viewer: { userId: string; teamId: string; teamRole: NuphosTeamRole },
  timeZone: string,
  now = new Date(),
): Promise<UsageSpikeView> {
  const { userId, teamId } = viewer

  if ((await readSpikeRow(userId))?.timeZone !== timeZone)
    await saveSpikeChoice(userId, { timeZone })
  // Also here, so use that ended inside the pause between two checks is not missed.
  await checkUsageSpike(userId, teamId, now)
  const row = await readSpikeRow(userId)
  const enabled = row?.enabled !== false
  const notice = row?.notice

  if (!enabled || notice?.teamId !== teamId || notice.day !== localDay(now, timeZone))
    return { enabled, notice: null }
  const { teamId: _team, ...shown } = notice

  return {
    enabled,
    notice: {
      ...shown,
      conversation: await readTopConversation({ ...viewer, timeZone }, notice.unit, now),
    },
  }
}
