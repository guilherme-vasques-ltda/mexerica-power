// The day's notice for the command line, which has no notification to raise: it asks after a reply
// ends and prints what comes back (MEP-1775). It takes the same turn as the Desktop and the phone.
import { normalizeLanguage } from '@/mexerica/error-copy'

import { mayNotifyNow } from '../../../../../packages/notice-rule/src/notice-rule.ts'
import { localDay } from '../berga/brief-policy'
import { silencedUntilOf } from '../silence/store'

import { usageSpikeAlert } from './push'
import { claimNotice, readSpikeRow } from './store'
import { readTopConversation } from './usage'

import type { NuphosTeamRole } from '@/lib/identity/types'

/** Today's untold notice, in words, once; null when there is nothing to say now. */
export async function takeTerminalNotice(
  viewer: { userId: string; teamId: string; teamRole: NuphosTeamRole },
  language: string,
  now = new Date(),
) {
  const { userId, teamId } = viewer
  const row = await readSpikeRow(userId)

  if (!row?.timeZone || !row.notice || row.enabled === false) return null
  const { timeZone, notice } = row

  if (notice.shown || notice.teamId !== teamId || notice.day !== localDay(now, timeZone))
    return null
  if (!mayNotifyNow({ kind: 'other', silencedUntil: await silencedUntilOf(userId, now), now }))
    return null
  const conversation = await readTopConversation({ ...viewer, timeZone }, notice.unit, now)

  if (!(await claimNotice(userId, teamId, notice.day))) return null

  return usageSpikeAlert(notice, conversation, normalizeLanguage(language))
}
