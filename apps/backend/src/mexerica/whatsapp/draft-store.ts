import { db } from '@/lib/db'

import type { SealedValue } from './session-crypto'
import type { ObjectId } from 'mongodb'

export type Owner = { userId: string; botId: string; teamId: string }
export type Draft = Owner & {
  _id: ObjectId
  contactId: string
  inReplyTo?: string
  reference: string
  account: string
  destination: string
  binding: string
  createdAt: Date
  expiresAt: Date
  revision: number
  state: 'pending' | 'sending'
  sealed?: SealedValue
}

export const drafts = () => db().collection<Draft>('mexerica_whatsapp_drafts')
export const day = 86_400_000
// Host mode never writes content to the database. A restart loses the proposal,
// never the send lock. Bound the memory a stream of proposals can occupy.
const temporary = new Map<
  string,
  Pick<Draft, 'botId' | 'teamId' | 'userId'> & {
    text: string
    timer: ReturnType<typeof setTimeout>
  }
>()
let indexed: Promise<unknown> | undefined

export function forgetText(id: string) {
  const entry = temporary.get(id)

  if (entry) clearTimeout(entry.timer)
  temporary.delete(id)
}

export function holdText(id: string, owner: Owner, text: string) {
  const timer = setTimeout(() => forgetText(id), day)

  timer.unref()
  temporary.set(id, { ...owner, text, timer })
}

export const hasRoom = () => temporary.size < 2048
export const heldText = (id: string) => temporary.get(id)?.text

export async function eraseDrafts(
  scope: { userId: string } | { teamId: RegExp } | { botId: { $in: string[] } },
) {
  for (const [id, row] of temporary) {
    if (
      ('userId' in scope && row.userId === scope.userId) ||
      ('teamId' in scope && scope.teamId.test(row.teamId)) ||
      ('botId' in scope && scope.botId.$in.includes(row.botId))
    )
      forgetText(id)
  }
  await drafts().deleteMany(scope)
}

export async function readyDrafts() {
  indexed ??= drafts()
    .createIndexes([
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
      { key: { botId: 1, contactId: 1, state: 1 } },
    ])
    .catch((error) => {
      indexed = undefined
      throw error
    })
  await indexed
}
