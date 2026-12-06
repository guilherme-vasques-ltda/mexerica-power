// How much a bot may find in one turn of the person's (MEP-194): each contacts or notes search is
// cut to what the turn has left, so no turn can read the address book or the notes page after
// page. In memory: one process, one map, the turns it saw last.

import { refusal } from './transport'

import type { DeviceAppResult } from './transport'

export const CONTACTS_PER_TURN = 300
export const NOTES_PER_TURN = 100
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100
const KEPT_TURNS = 1000

/** The searches a turn counts: the list each answer holds and how many one turn may find. */
const COUNTED: Readonly<Record<string, { items: string; perTurn: number }>> = {
  search_contacts: { items: 'contacts', perTurn: CONTACTS_PER_TURN },
  search_notes: { items: 'notes', perTurn: NOTES_PER_TURN },
}

const spent = (items: string, perTurn: number) =>
  refusal(
    'invalid',
    `This turn already read ${String(perTurn)} ${items}, the most one turn may. Tell the person, in their language, and ask them for a narrower search in their next message.`,
  )

type Args = Record<string, unknown>

export type SearchBudget = {
  /** Sends a counted search with its page cut to what the turn has left; any other call as it is. */
  send: (
    turn: string,
    operation: string,
    args: Args,
    send: (args: Args) => Promise<DeviceAppResult>,
  ) => Promise<DeviceAppResult>
}

/** How many items a search's answer holds. */
function itemsRead(result: DeviceAppResult, items: string): number {
  const data = result.ok ? result.data : undefined
  const list =
    data && typeof data === 'object' ? (data as Record<string, unknown>)[items] : undefined

  return Array.isArray(list) ? list.length : 0
}

export function searchBudget(): SearchBudget {
  const used = new Map<string, number>()

  return {
    send: async (turn, operation, args, send) => {
      const counted = Object.hasOwn(COUNTED, operation) ? COUNTED[operation] : undefined

      if (!counted) return await send(args)
      const key = `${operation} ${turn}`
      const asked = args.limit
      const wanted =
        typeof asked === 'number' && Number.isInteger(asked) && asked >= 1
          ? Math.min(asked, MAX_LIMIT)
          : DEFAULT_LIMIT
      const before = used.get(key) ?? 0
      const reserved = Math.min(wanted, counted.perTurn - before)

      if (reserved <= 0) return spent(counted.items, counted.perTurn)
      used.delete(key)
      used.set(key, before + reserved)
      const oldest = used.keys().next().value

      if (used.size > KEPT_TURNS && oldest !== undefined) used.delete(oldest)
      const result = await send({ ...args, limit: reserved })
      const now = used.get(key)

      if (now !== undefined)
        used.set(key, Math.max(0, now - reserved + itemsRead(result, counted.items)))

      return result
    },
  }
}
