/**
 * A Google service's direct accounts without the ones a Mexerica Plugins row was moved from: the
 * same account is listed once, as that row (MEP-297). An older server names no origin, and
 * every direct account stays.
 */
export function withoutMovedCopies<T extends { id: string }>(
  direct: readonly T[],
  plugin: readonly { olderRecord?: string }[],
): T[] {
  const moved = new Set(plugin.map(({ olderRecord }) => olderRecord))

  return direct.filter(({ id }) => !moved.has(id))
}
