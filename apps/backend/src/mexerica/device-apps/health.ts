// The health summary a bot may ask an iPhone for (MEP-1785): steps, sleep and workouts, one line per
// day, never a raw sample. Read only, at most 31 days. The numbers go to the AI the person connected,
// which is what they allow on the Device apps screen; nothing here is logged or kept.

export const HEALTH_KINDS = ['steps', 'sleep', 'workouts'] as const
export const HEALTH_MAX_DAYS = 31

const DAY_MS = 86_400_000
const KNOWN: ReadonlySet<unknown> = new Set(HEALTH_KINDS)

/** Goes with every health answer, whichever bot asked. */
export const HEALTH_NOTE =
  'Use only these numbers and say their dates. A day or kind without data means it was not found or Mexerica has no access to it, which iPhone does not tell apart: say so and never guess. ' +
  'You are not a health professional: give no diagnosis, medicine or dose, say so once, and what the person’s own professional told them comes first.'

/** A calendar day as YYYY-MM-DD in milliseconds, or null when it is not a real one. */
function day(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const at = Date.parse(`${value}T00:00:00Z`)

  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(value) ? at : null
}

/** Only the fields the iPhone reads, checked, or why the request is refused before it is sent. */
export function healthRequest(
  args: Record<string, unknown>,
): { args: Record<string, unknown> } | { problem: string } {
  const { kinds, from, to } = args

  if (!Array.isArray(kinds) || kinds.length === 0 || !kinds.every((kind) => KNOWN.has(kind)))
    return { problem: `Pass kinds, one or more of: ${HEALTH_KINDS.join(', ')}. Nothing was read.` }
  const asked = { kinds: HEALTH_KINDS.filter((kind) => kinds.includes(kind)) }

  if (from === undefined && to === undefined) return { args: asked }
  const first = day(from)
  const last = day(to)

  if (first === null || last === null)
    return { problem: 'Pass both from and to as YYYY-MM-DD, or neither. Nothing was read.' }
  if (last < first || (last - first) / DAY_MS + 1 > HEALTH_MAX_DAYS)
    return {
      problem: `Pass from before to, at most ${String(HEALTH_MAX_DAYS)} days in all. Nothing was read.`,
    }

  return { args: { ...asked, from, to } }
}

export const SHARED_BOT =
  'Nothing was read. Tell the person, in their language: this Bot is in a chat other people read or in an outside channel, so it cannot read Health; use a Bot that talks only with you. Do not retry.'
