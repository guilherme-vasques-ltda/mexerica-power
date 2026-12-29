import { parsed } from '../bot-storage/http'
import { actorFor, denied } from './access'
import { withdrawalSchema } from './schema'
import { conflict, documents } from './storage'
import type { Actor } from './access'

// Moderation of the public copy must never fetch the underlying private draft.
export async function withdrawPublication(actor: Actor, id: string, body: unknown) {
  const { withdrawKey } = parsed(withdrawalSchema, body)

  if (actor.botId || !(await actorFor(actor.teamId, actor.userId)).teamAdmin) return denied()
  const result = await documents().updateOne(
    {
      _id: id,
      teamId: actor.teamId,
      archived: false,
      publicationId: withdrawKey,
      published: { $exists: true },
    },
    { $inc: { sequence: 1 }, $unset: { published: '', publicationId: '' } },
  )

  if (!result.matchedCount) conflict()
}
