import { db } from '@/lib/db'

/** What a Mexerica Plugins card was concluded with, kept so a retry can only deliver the same. */
type Conclusion = { _id: string; connection: string; botIds: string[]; at: Date }

export type CardAnswer = {
  teamId: string
  sessionId: string
  requestId: string
  connection: string
  botIds: string[]
}

const conclusions = () => db().collection<Conclusion>('mexerica_chat_connect_conclusions')
const keyOf = (args: CardAnswer) => [args.teamId, args.sessionId, args.requestId].join(':')
const botsOf = (botIds: string[]) => [...new Set(botIds)].sort((a, b) => a.localeCompare(b))
const sameAs = (found: Conclusion, args: CardAnswer) =>
  found.connection === args.connection &&
  JSON.stringify(found.botIds) === JSON.stringify(botsOf(args.botIds))

/** Whether this card was already concluded with another connection or other Bots. */
export async function concludedOtherwise(args: CardAnswer): Promise<boolean> {
  const found = await conclusions().findOne({ _id: keyOf(args) })

  return found !== null && !sameAs(found, args)
}

/**
 * Keeps the conclusion once the card closed, the first one only: a card reopened because its bot
 * could not be woken then takes only the same answer again. False when another was kept first.
 */
export async function conclude(args: CardAnswer): Promise<boolean> {
  const kept = await conclusions().findOneAndUpdate(
    { _id: keyOf(args) },
    {
      $setOnInsert: { connection: args.connection, botIds: botsOf(args.botIds), at: new Date() },
    },
    { upsert: true, returnDocument: 'after' },
  )

  return kept !== null && sameAs(kept, args)
}
