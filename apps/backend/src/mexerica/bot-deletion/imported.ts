// What an import kept of a deleted Bot (MEP-1606).
import { db } from '@/lib/db'

import type { BotDeletion } from './store'
import type { ObjectId } from 'mongodb'

/** The record of an import keeps each Bot whole: its instructions, memories and schedules. */
export async function eraseImported({
  teamId,
  userId,
  sessionIds,
}: Pick<BotDeletion, 'teamId' | 'userId' | 'sessionIds'>) {
  const imports = db().collection<Record<string, unknown>>('agent_bot_imports')
  const found = await imports
    .find({ teamId, userId, 'items.sessionId': { $in: sessionIds } })
    .project<{ _id: ObjectId; items: { key: string; kind: string; sessionId: string }[] }>({
      items: 1,
    })
    .toArray()

  for (const { _id, items } of found)
    for (const { key } of items.filter(
      (item) => item.kind === 'bot' && sessionIds.includes(item.sessionId),
    ))
      await imports.updateOne({ _id }, {
        $pull: { 'manifest.bots': { key }, items: { kind: 'bot', key } },
        $unset: { [`avatars.${key}`]: '' },
      } as never)
  // A group that came along lists the Bots it was made with.
  await imports.updateMany(
    { teamId, userId, 'items.members': { $in: sessionIds } },
    {
      $pull: { 'items.$[].members': { $in: sessionIds } },
      $unset: { 'items.$[led].lead': '' },
    } as never,
    { arrayFilters: [{ 'led.lead': { $in: sessionIds } }] },
  )
}
