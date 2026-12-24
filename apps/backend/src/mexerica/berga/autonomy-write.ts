// When a write the person's own turn may do without a card asks after all (MEP-1982).
import { cleanTurn } from '../act-alone/clean-turn'
import { bergaRenamesAlone, RENAME_TOOL } from '../act-alone/rename'
import { inSuspectTurn } from '../outside-check/suspect-turn'
import { WRITES } from '../personal-areas-tools/schema'

import { DIRECTOR_LESSONS_TOOL, DIRECTOR_SETTINGS_TOOL } from './director-tools-input'

type Turn = Parameters<typeof cleanTurn>[0]

/** What stays and guides later turns: a personal memory, and Berga's Director. */
function guidesLater(tool: string, input: unknown) {
  const { action, changes } = (input ?? {}) as { action?: unknown; changes?: unknown }

  return (
    tool === 'save_memory' ||
    (tool === DIRECTOR_SETTINGS_TOOL && changes !== undefined) ||
    (tool === DIRECTOR_LESSONS_TOOL && action !== 'list')
  )
}

export const writeChecks = { clean: cleanTurn, renames: bergaRenamesAlone, suspect: inSuspectTurn }

/**
 * After a result that read like an order, every write asks, as the Bot is told. What guides later
 * turns, or replaces what a task says, also asks after any reading from outside; "read this and
 * make me a task" does not.
 */
export async function writeAsks(turn: Turn, tool: string, input: unknown, checks = writeChecks) {
  if (tool === RENAME_TOOL) return !(await checks.renames(turn))
  if (tool === 'personal_task_update' || guidesLater(tool, input))
    return !(await checks.clean(turn))

  return (WRITES as ReadonlySet<string>).has(tool) && (await checks.suspect(turn.sessionId))
}
