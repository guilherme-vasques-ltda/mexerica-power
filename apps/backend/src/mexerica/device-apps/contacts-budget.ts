// How many contacts a bot may read in one turn of the person's (MEP-194): each search is cut to
// what the turn has left, so no turn can read the address book page after page. In memory: one
// process, one map, the turns it saw last.

import { refusal } from './transport'

import type { DeviceAppResult } from './transport'

export const CONTACTS_PER_TURN = 300
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100
const KEPT_TURNS = 1000

const SPENT = refusal(
  'invalid',
  `This turn already read ${String(CONTACTS_PER_TURN)} contacts, the most one turn may. Tell the person, in their language, and ask them for a narrower search in their next message.`,
)

type Args = Record<string, unknown>

export type ContactsBudget = {
  /** Sends a search with its page cut to what the turn has left and counts what it read. */
  search: (
    turn: string,
    args: Args,
    send: (args: Args) => Promise<DeviceAppResult>,
  ) => Promise<DeviceAppResult>
}

/** How many contacts a search's answer holds. */
function contactsRead(result: DeviceAppResult): number {
  const data = result.ok ? result.data : undefined
  const contacts =
    data && typeof data === 'object' ? (data as Record<string, unknown>).contacts : undefined

  return Array.isArray(contacts) ? contacts.length : 0
}

export function contactsBudget(perTurn = CONTACTS_PER_TURN): ContactsBudget {
  const used = new Map<string, number>()

  return {
    search: async (turn, args, send) => {
      const asked = args.limit
      const wanted =
        typeof asked === 'number' && Number.isInteger(asked) && asked >= 1
          ? Math.min(asked, MAX_LIMIT)
          : DEFAULT_LIMIT
      const spent = used.get(turn) ?? 0
      const reserved = Math.min(wanted, perTurn - spent)

      if (reserved <= 0) return SPENT
      used.delete(turn)
      used.set(turn, spent + reserved)
      const oldest = used.keys().next().value

      if (used.size > KEPT_TURNS && oldest !== undefined) used.delete(oldest)
      const result = await send({ ...args, limit: reserved })
      const now = used.get(turn)

      if (now !== undefined) used.set(turn, Math.max(0, now - reserved + contactsRead(result)))

      return result
    },
  }
}
