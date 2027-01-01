import { paneShowingSession } from '../../app/workspace/splitLayout.ts'

import { shownInPane } from './shownInPane.ts'

import type { DropZone } from '../../app/workspace/splitLayout'
import type { WorkspaceStore } from '../../app/workspace/store/workspaceStore'

export type DragSeed = { sessionId: string; teamId?: string }

/** What is being dragged: a pane by its grip, or else a sidebar chat. */
export type DragSource = { pane: string | null; seed: DragSeed | null }

/** `pane` is the one that leaves its place; a chat not shown yet has none. */
export type DropDecision =
  { kind: 'swap' | 'move'; pane: string } | { kind: 'open' | 'split'; seed: DragSeed }

/**
 * What letting go on `target` would do now, for both the preview and the drop;
 * null for nothing. `panes` are the ones on screen.
 */
export function dropDecision(
  { pane, seed }: DragSource,
  panes: string[],
  stores: Map<string, WorkspaceStore>,
  target: string,
  zone: DropZone,
): DropDecision | null {
  const current = stores.get(target)?.getState()

  if (!current) return null
  // A chat already open in a pane moves with that pane rather than opening twice.
  const moving =
    pane ??
    (seed &&
      paneShowingSession(
        [target, ...panes],
        (id) => shownInPane(stores.get(id)),
        seed.sessionId,
        seed.teamId,
      ))

  if (moving === target) return null
  if (moving) return { kind: zone === 'center' ? 'swap' : 'move', pane: moving }
  if (!seed) return null
  if (zone === 'center') return { kind: 'open', seed }

  return current.teamsKnown && current.teamScope ? { kind: 'split', seed } : null
}
