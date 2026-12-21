// What an agent's call names as a target, wherever it names it: a path segment, a query value, a top-level
// body field, a tool argument. A session id is recognised by looking it up, not by the name of the field
// that carries it, so a route or tool added later is covered without being listed (MEP-1574).
import { AppError } from '@/lib/errors'

import { observerMayReach } from './boundary'

// An id has digits in it; a word of a route ("credential-options") does not, and is never looked up.
const SHAPE = /^(?=.*\d)[\w.:-]{16,200}$/u
const MAX_CANDIDATES = 50

function ofValue(value: unknown): string[] {
  if (typeof value === 'string') return SHAPE.test(value.trim()) ? [value.trim()] : []
  if (Array.isArray(value))
    return value.flatMap((item) => (typeof item === 'string' ? ofValue(item) : []))

  return []
}

/** The strings in a request or tool arguments that could be a session id: top-level values, and lists of them. */
export function idCandidates(parts: {
  path?: string
  query?: Record<string, string[]>
  args?: unknown
}): string[] {
  const fromPath = (parts.path ?? '').split('/').flatMap((segment) => {
    try {
      return ofValue(decodeURIComponent(segment))
    } catch {
      return []
    }
  })
  const fromQuery = Object.values(parts.query ?? {}).flatMap((values) =>
    values.flatMap((value) => value.split(',').flatMap((part) => ofValue(part))),
  )
  const args = parts.args
  const fromArgs =
    args && typeof args === 'object' && !Array.isArray(args)
      ? Object.values(args).flatMap((value) => ofValue(value))
      : ofValue(args)

  return [...new Set([...fromPath, ...fromQuery, ...fromArgs])]
}

/** Whether `observer` may reach every session the candidates name. A person (null) reaches all. */
export async function mayReachAll(observer: string | null, candidates: string[]): Promise<boolean> {
  if (observer === null || candidates.length === 0) return true
  if (candidates.length > MAX_CANDIDATES) return false

  for (const id of candidates) if (!(await observerMayReach(observer, id))) return false

  return true
}

/** Refuses, as if it did not exist, a call by an agent that names a session inside a boundary it is not in. */
export async function refuseReservedTargets(
  observer: string,
  request: {
    method: string
    path: string
    query: Record<string, string[]>
    json: boolean
    body: () => Promise<unknown>
  },
): Promise<void> {
  const writes = /^(POST|PUT|PATCH|DELETE)$/u.test(request.method)
  const args = writes && request.json ? await request.body().catch(() => null) : null

  if (
    !(await mayReachAll(observer, idCandidates({ path: request.path, query: request.query, args })))
  )
    throw new AppError(404, 'not_found', 'Conversation not found')
}
