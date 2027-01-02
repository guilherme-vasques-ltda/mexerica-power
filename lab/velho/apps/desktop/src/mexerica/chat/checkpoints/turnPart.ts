// The round key the server stores on a Bot's reply (MEP-1488): a `data-mexerica-turn` part, never
// drawn. Only the server writes it, once, on the reply of the run that started that round.
export const TURN_PART = 'data-mexerica-turn'

export type TurnPart = { type: typeof TURN_PART; data: { turnKey: string } }

const KEY = /^[\w.:@-]{1,200}$/u

/** The part as stored, or null when it is not one. */
export function readTurnPart(value: { data?: unknown }): TurnPart | null {
  const turnKey = (value.data as { turnKey?: unknown } | null | undefined)?.turnKey

  return typeof turnKey === 'string' && KEY.test(turnKey)
    ? { type: TURN_PART, data: { turnKey } }
    : null
}

/** The round key on a message, when it carries exactly one. */
export function turnKeyOf(message: { parts: readonly unknown[] }): string | undefined {
  const keys = message.parts.flatMap((part) =>
    (part as { type?: unknown }).type === TURN_PART
      ? [readTurnPart(part as { data?: unknown })?.data.turnKey]
      : [],
  )

  return keys.length === 1 ? keys[0] : undefined
}
