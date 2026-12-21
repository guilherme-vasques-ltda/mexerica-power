// A second line behind the checks each surface makes on the conversation it has resolved (MEP-1574):
// what an agent's call names as a target by the field it puts it in. It looks only at fields whose
// name says they hold a conversation, never at free text, and it is no proof by itself.
import { AppError } from '@/lib/errors'

import { observerMayReach } from './boundary'

// An id has digits in it; a word of a route ("credential-options") does not.
const SHAPE = /^(?=.*\d)[\w.:-]{16,200}$/u
// Fields such as session_id, parentSessionId, threadIds, id: the name says what the value is.
const TARGET_FIELD =
  /^(?:[a-z]*(?:session|conversation|thread|channel|bot|agent|parent|target|chat))?ids?$/u
const TARGET_SEGMENT = /^(?:conversations?|sessions?|threads?|channels?|bots?|agents?|chats?)$/u

const fieldName = (name: string) => name.toLowerCase().replaceAll(/[^a-z]/gu, '')
const isTargetField = (name: string) => TARGET_FIELD.test(fieldName(name))

function ofValue(value: unknown): string[] {
  if (typeof value === 'string') return SHAPE.test(value.trim()) ? [value.trim()] : []
  if (Array.isArray(value))
    return value.flatMap((item) => (typeof item === 'string' ? ofValue(item) : []))

  return []
}

const ofFields = (fields: Iterable<[string, unknown]>) =>
  [...fields].flatMap(([name, value]) => (isTargetField(name) ? ofValue(value) : []))

/** The values of a request or of tool arguments that sit in a field named for a conversation. */
export function idCandidates(parts: {
  path?: string
  query?: Record<string, string[]>
  args?: unknown
}): string[] {
  const segments = (parts.path ?? '').split('/')
  const fromPath = segments.flatMap((segment, index) => {
    if (!TARGET_SEGMENT.test(segments[index - 1] ?? '')) return []
    try {
      return ofValue(decodeURIComponent(segment))
    } catch {
      return []
    }
  })
  const fromQuery = ofFields(
    Object.entries(parts.query ?? {}).map(
      ([name, values]) => [name, values.flatMap((value) => value.split(','))] as const,
    ),
  )
  const args = parts.args
  const fromArgs =
    args && typeof args === 'object' && !Array.isArray(args) ? ofFields(Object.entries(args)) : []

  return [...new Set([...fromPath, ...fromQuery, ...fromArgs])]
}

/** Whether `observer` may reach every session the candidates name. A person (null) reaches all. */
export async function mayReachAll(observer: string | null, candidates: string[]): Promise<boolean> {
  if (observer === null || candidates.length === 0) return true
  const reached = await Promise.all(candidates.map((id) => observerMayReach(observer, id)))

  return reached.every(Boolean)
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
