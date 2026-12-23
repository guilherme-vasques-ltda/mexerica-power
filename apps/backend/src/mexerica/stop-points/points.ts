// MEP-1782: where the person asks an automation to stop and ask first ("before sending the email").
// It is a request the Bot reads, never a lock: approvals and permissions stay above it.
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/trigger-guard'

export const MAX_STOP_POINTS = 10
export const MAX_STOP_POINT_CHARS = 200

type Actor = Parameters<typeof isAgentCaller>[0]

const refuse = (message: string) => new AppError(400, 'invalid_stop_points', message)

/** The list as it is kept: one line each, without blanks or repeats. Undefined when not sent. */
export function parseStopPoints(value: unknown): string[] | undefined {
  if (value === undefined) return undefined
  if (value === null) return []
  if (!Array.isArray(value) || !value.every((point): point is string => typeof point === 'string'))
    throw refuse('stopPoints must be a list of texts')
  const points = new Map<string, string>()

  for (const raw of value) {
    const point = raw.replace(/\s+/gu, ' ').trim()

    if (!point) continue
    if (Array.from(point).length > MAX_STOP_POINT_CHARS)
      throw refuse(`Each stop point takes up to ${String(MAX_STOP_POINT_CHARS)} characters`)
    const key = point.toLowerCase()

    if (!points.has(key)) points.set(key, point)
  }
  if (points.size > MAX_STOP_POINTS)
    throw refuse(`An automation takes up to ${String(MAX_STOP_POINTS)} stop points`)

  return [...points.values()]
}

/** A Bot may suggest a point on its own draft, but never takes one away. */
export function assertAgentKeepsStopPoints(
  actor: Actor,
  before: readonly string[] | undefined,
  next: readonly string[] | undefined,
): void {
  if (!next || !isAgentCaller(actor)) return
  if ((before ?? []).some((point) => !next.includes(point)))
    throw new AppError(
      403,
      'stop_point_needs_owner',
      'Only the owner can change or remove a stop point, in the app. A Bot can only add one.',
    )
}

/** An automation that only posts to a channel starts no turn, so nothing there could stop. */
export async function assertStopPointsTarget(
  points: readonly string[] | undefined,
  targetSessionId?: string,
): Promise<void> {
  if (!points?.length) return
  if (!targetSessionId || (await getConversationBySessionId(targetSessionId))?.kind === 'channel')
    throw refuse('Stop points are only available for automations that start a turn')
}
