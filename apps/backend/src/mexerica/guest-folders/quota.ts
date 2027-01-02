import { withTransaction } from '@/lib/db'
import { usageDay } from '@/mexerica/guest-turn/store'

import { admit } from './access'
import { audit, auditGuest, guestActor } from './audit'
import { activeAt, DAY_MS, shares } from './store'

import type { GuestMessageKind } from './contract'
import type { Share } from './store'

export const canSend = (share: Share | null, kind: GuestMessageKind) =>
  share?.rights.comment === true && (kind === 'comment' || share.rights.request)

export function balance(share: Share, now = new Date()) {
  return {
    today: Math.max(
      0,
      share.limits.daily - (share.used.day === usageDay(now) ? share.used.today : 0),
    ),
    total: Math.max(0, share.limits.total - share.used.total),
    nextDay: new Date(Date.parse(usageDay(now)) + DAY_MS),
  }
}

export async function sendMessage(
  share: Share,
  cookie: string,
  { kind, text }: { kind: GuestMessageKind; text: string },
) {
  if (!share.sessionHash) return 'gone'
  let sent = false

  await withTransaction(async (session) => {
    const now = new Date()
    const day = usageDay(now)
    const charged = await shares().findOneAndUpdate(
      {
        _id: share._id,
        sessionHash: share.sessionHash,
        ...activeAt(now),
        'rights.comment': true,
        ...(kind === 'request' && { 'rights.request': true }),
        $expr: {
          $and: [
            { $lt: ['$used.total', '$limits.total'] },
            { $or: [{ $ne: ['$used.day', day] }, { $lt: ['$used.today', '$limits.daily'] }] },
          ],
        },
      },
      [
        {
          $set: {
            used: {
              day,
              total: { $add: ['$used.total', 1] },
              today: { $cond: [{ $eq: ['$used.day', day] }, { $add: ['$used.today', 1] }, 1] },
            },
          },
        },
      ],
      { session },
    )

    sent = charged !== null
    if (charged) await audit(charged, { ...guestActor(charged), action: kind, text }, session)
  })

  const current = await admit(share._id, cookie)

  if (!current) return 'gone'
  if (!canSend(current, kind)) return 'denied'
  if (sent) return 'sent'
  const left = balance(current)

  if (!left.total || !left.today) {
    if (!(await auditGuest(current, 'quota'))) return 'gone'
    if (!canSend(await admit(share._id, cookie), kind)) return 'gone'

    return left.total ? left.nextDay : 'total'
  }

  return 'gone'
}
