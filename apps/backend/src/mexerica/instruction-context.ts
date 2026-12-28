import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { INSTRUCTION_LIMITS } from '@/lib/instructions/schema'

import { BERGA_SOURCE, NOT_BERGA, isBerga } from './berga/marker'
import { assertNoSecretInInstructions } from './instruction-secrets'

type Owner = { teamId: string; userId: string }

export const contextEdit = z
  .object({
    scope: z.enum(['group', 'berga']),
    sessionId: z.string().min(1).max(256),
    previous: z.string(),
    text: z.string().trim().max(INSTRUCTION_LIMITS.contentChars),
  })
  .strict()

// Use the same conversation fields that channel_read and the private coordinator read.
// No general-purpose conversation editing and no read of another member's preferences.
const group = { kind: 'channel', group: true, ...NOT_BERGA } as const
const coordinator = { 'metadata.source': BERGA_SOURCE, public: { $ne: true } }
const active = (owner: Owner) => ({
  teamId: owner.teamId,
  userId: owner.userId,
  archivedAt: { $exists: false },
  external: { $exists: false },
})

export async function listInstructionContext(owner: Owner) {
  const rows = await agentConversations()
    .find(
      { ...active(owner), $or: [group, coordinator] },
      {
        projection: {
          sessionId: 1,
          title: 1,
          instructions: 1,
          bergaPreferences: 1,
          'metadata.source': 1,
        },
      },
    )
    .toArray()

  return rows.map((row) => {
    const berga = isBerga(row)

    return {
      sessionId: row.sessionId,
      title: row.title,
      scope: berga ? 'berga' : 'group',
      text: (berga ? row.bergaPreferences : row.instructions) ?? '',
    }
  })
}

export async function saveInstructionContext(owner: Owner, input: z.infer<typeof contextEdit>) {
  const { scope, sessionId, previous, text } = input
  const field = scope === 'berga' ? 'bergaPreferences' : 'instructions'

  await assertNoSecretInInstructions(text)
  const result = await agentConversations().updateOne(
    {
      ...active(owner),
      sessionId,
      ...(scope === 'berga' ? coordinator : group),
      ...(previous
        ? { [field]: previous }
        : { $or: [{ [field]: '' }, { [field]: { $exists: false } }] }),
    },
    text ? { $set: { [field]: text } } : { $unset: { [field]: '' } },
  )

  if (!result.matchedCount)
    throw new AppError(
      409,
      'instruction_context_changed',
      'Instructions changed or became unavailable. Reload and try again.',
    )

  return { text }
}
