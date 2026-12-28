// Automations by place (MEP-1912): one starts when its owner arrives somewhere or leaves. Where that is
// stays on their iPhone: the server keeps which of the two it waits for, and never a name, an address
// or a coordinate.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/trigger-guard'

export const PLACE_EVENTS = ['arrive', 'leave'] as const
export type PlaceEvent = (typeof PLACE_EVENTS)[number]
export type PlaceStart = { event: PlaceEvent }

/** Exactly `{ event }`: a field more, such as where the place is, is refused and never kept. */
export function parsePlaceStart(value: unknown): PlaceStart {
  const fields = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const event = PLACE_EVENTS.find((each) => each === (fields as { event?: unknown }).event)

  if (!event || Object.keys(fields).length !== 1)
    throw new AppError(
      400,
      'invalid_place',
      'place must be { event: "arrive" } or { event: "leave" } and nothing else',
    )

  return { event }
}

/** What a new Trigger waits for, or nothing for one of another type. */
export function placeOfNewTrigger(
  input: { triggerType: string; place?: unknown },
  caller: Parameters<typeof isAgentCaller>[0],
  enabled = config.mexericaPlaceAutomations,
): PlaceStart | undefined {
  if (input.triggerType !== 'place') {
    if (input.place !== undefined)
      throw new AppError(400, 'invalid_place', 'place is only valid for a place Trigger')

    return
  }
  if (!enabled)
    throw new AppError(409, 'place_automations_off', 'Automations by place are not available')
  // Only the person's iPhone knows the place, so a Bot has nothing to draft.
  if (isAgentCaller(caller))
    throw new AppError(
      403,
      'place_needs_owner',
      'Only the owner can create an automation by place, in the app on their iPhone.',
    )

  return parsePlaceStart(input.place)
}

export const placeDescription = (place?: { event?: string }) =>
  place?.event === 'leave' ? 'When you leave a place' : 'When you arrive at a place'
