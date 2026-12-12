// The order a post's objects show in (#6602, Mexerica's design): what waits on the viewer
// first, so a question never hides behind "more".
import { entityState } from '../../components/channels/entityRefParts.ts'

import type { EntityRef, ResolvedEntityRef } from '../../api/entity-ref-types.ts'

/** How many show before "Show more". */
export const SHOWN = 3

/** An Inbox question still open for the viewer. */
export function waitsOnViewer(entity: ResolvedEntityRef | undefined): boolean {
  return Boolean(entity?.accessible && entity.kind === 'decision' && entity.status === 'pending')
}

function overdue(entity: ResolvedEntityRef | undefined, now: number): boolean {
  return Boolean(
    entity?.accessible && entity.kind === 'todo' && entityState(entity, now).tone === 'attention',
  )
}

/**
 * The refs in the order they show: open questions the viewer may answer, then overdue to-dos,
 * then the rest as the Bot wrote them. Within each, the Bot's order stays.
 */
export function orderEntities(
  refs: EntityRef[],
  resolved: (ResolvedEntityRef | undefined)[],
  now = Date.now(),
): EntityRef[] {
  const rank = (i: number) => {
    if (waitsOnViewer(resolved[i])) return 0

    return overdue(resolved[i], now) ? 1 : 2
  }

  return refs
    .map((ref, i) => ({ ref, i, rank: rank(i) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ ref }) => ref)
}
