// What the server reads of an agent's model settings beyond a flat list (MEP-409): choices the
// agent sends in groups, and the closest effort level when a saved one is not offered.

const MAX_GROUP_DEPTH = 3

/** ACP lets a select group its choices; the groups' choices are lifted into one list. */
export function flattenConfigChoices(choices: unknown[], depth = 0): unknown[] {
  return choices.flatMap((choice) => {
    const group = (choice as { options?: unknown } | null)?.options

    return Array.isArray(group) && depth < MAX_GROUP_DEPTH
      ? flattenConfigChoices(group, depth + 1)
      : [choice]
  })
}

const EFFORT_SCALE = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

const rank = (value: string) => EFFORT_SCALE.indexOf(value.toLowerCase())

/**
 * The offered level closest to the wanted one, the higher of two equally close. None when either
 * side is not on the scale. Only for a level carried over to another model or agent: what a
 * person asks for now is taken as it is or refused.
 */
export function matchNearestEffort(wanted: string, offered: string[]): string | undefined {
  const at = rank(wanted)

  if (at < 0) return undefined

  return offered
    .filter((value) => rank(value) >= 0)
    .toSorted((a, b) => Math.abs(rank(a) - at) - Math.abs(rank(b) - at) || rank(b) - rank(a))[0]
}
