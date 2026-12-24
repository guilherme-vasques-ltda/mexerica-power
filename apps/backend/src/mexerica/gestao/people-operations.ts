// What the private entry answers about people, in full. Only the owner's role holds `people.read`.
import { recentRemovals, removalState } from './account-removal'
import { decodeCursor } from './accounts'
import { listPeople, readPerson } from './people'
import { isRecordId } from './profiles'
import { brasiliaDay, listSignIns } from './sign-ins'

import type { Operation, OperationResult } from './operations'

const BAD = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })
const RANGE_MAX_MS = 366 * 86_400_000

/** The page asked for, or null when either part is not usable. */
function pageOf(body: Record<string, unknown>): { limit: number; cursor?: string } | null {
  const limit = body.limit ?? 50
  const cursor = body.cursor ?? undefined

  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) return null
  if (cursor !== undefined && typeof cursor !== 'string') return null
  try {
    decodeCursor(cursor)
  } catch {
    return null
  }

  return { limit, cursor }
}

export type PeopleReads = {
  list?: typeof listPeople
  read?: typeof readPerson
  signIns?: typeof listSignIns
  removal?: typeof removalState
  removals?: typeof recentRemovals
}

export function peopleOperations(
  termHmac: (term: string) => string,
  reads: PeopleReads = {},
): Record<string, Operation> {
  const list = reads.list ?? listPeople
  const read = reads.read ?? readPerson
  const signIns = reads.signIns ?? listSignIns
  const removal = reads.removal ?? removalState
  const removals = reads.removals ?? recentRemovals

  return {
    'POST /v1/people/list': {
      action: 'people.list',
      capability: 'people.read',
      limit: 'browse',
      run: async ({ body, now }) => {
        const page = pageOf(body)
        const query = body.query ?? ''

        if (!page) return BAD('invalid_page')
        if (typeof query !== 'string' || query.length > 254) return BAD('invalid_term')
        if (body.online !== undefined && typeof body.online !== 'boolean')
          return BAD('invalid_filter')
        const term = query.trim()

        return {
          body: await list({ ...page, query: term || undefined, online: body.online }, now),
          ...(term ? { termHmac: termHmac(term) } : {}),
        }
      },
    },
    'POST /v1/people/read': {
      action: 'people.read',
      capability: 'people.read',
      limit: 'read',
      run: async ({ body, now }) => {
        if (!isRecordId(body.id)) return BAD('invalid_id')

        return {
          // The account goes before its erasure ends, so the deletion is told apart from the person.
          body: { person: await read(body.id, now), removal: await removal(body.id) },
          target: { kind: 'account', id: body.id },
        }
      },
    },
    'GET /v1/people/removals': {
      action: 'people.removals',
      capability: 'people.read',
      run: async () => ({ body: { removals: await removals() } }),
    },
    'POST /v1/people/sign-ins': {
      action: 'people.sign-ins',
      capability: 'people.read',
      limit: 'read',
      run: async ({ body }) => {
        const page = pageOf(body)
        const from = brasiliaDay(body.from)
        const to = brasiliaDay(body.to)
        const id = body.id ?? undefined

        if (!page) return BAD('invalid_page')
        if (!from || !to || from > to || to.getTime() - from.getTime() > RANGE_MAX_MS)
          return BAD('invalid_filter')
        if (id !== undefined && !isRecordId(id)) return BAD('invalid_id')

        return {
          body: await signIns({ ...page, from, to, userId: id }),
          ...(id ? { target: { kind: 'account' as const, id } } : {}),
        }
      },
    },
  }
}
