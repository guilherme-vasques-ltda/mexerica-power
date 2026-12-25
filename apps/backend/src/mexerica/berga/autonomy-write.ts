// When a write the person's own turn may do without a card asks after all (MEP-1982).
import { cleanTurn } from '../act-alone/clean-turn'
import { bergaRenamesAlone, RENAME_TOOL } from '../act-alone/rename'
import { editsTaskAlone, tasksAsk } from '../act-alone/task-edit'
import { inSuspectTurn } from '../outside-check/suspect-turn'
import { PERSONAL_AREA_TOOLS, WRITES } from '../personal-areas-tools/schema'

import { DIRECTOR_LESSONS_TOOL, DIRECTOR_SETTINGS_TOOL } from './director-tools-input'

type Turn = Parameters<typeof cleanTurn>[0]

/** What stays and guides later turns: a personal memory, and Berga's Director. */
function guidesLater(tool: string, input: unknown) {
  const { action, changes } = (input ?? {}) as { action?: unknown; changes?: unknown }

  return (
    tool === 'save_memory' ||
    tool === 'loop_schedule' ||
    (tool === DIRECTOR_SETTINGS_TOOL && changes !== undefined) ||
    (tool === DIRECTOR_LESSONS_TOOL && action !== 'list')
  )
}

export const writeChecks = {
  clean: cleanTurn,
  edits: editsTaskAlone,
  renames: bergaRenamesAlone,
  suspect: inSuspectTurn,
  tasksAsk,
}

const own = (tool: string) => (WRITES as ReadonlySet<string>).has(tool)
const task = (tool: string) =>
  own(tool) && PERSONAL_AREA_TOOLS[tool as keyof typeof PERSONAL_AREA_TOOLS] === 'tasks'

/**
 * After a result that read like an order, every write asks, as the Bot is told. What guides later
 * turns, or replaces what a task says, also asks after any reading from outside; "read this and
 * make me a task" does not. Who chose to be asked first about My tasks is asked either way.
 */
export async function writeAsks(turn: Turn, tool: string, input: unknown, checks = writeChecks) {
  if (tool === RENAME_TOOL) return !(await checks.renames(turn))
  if (guidesLater(tool, input)) return !(await checks.clean(turn))
  if (task(tool) && (await checks.tasksAsk(turn))) return true
  if (tool === 'personal_task_update') return !(await checks.edits(turn))

  return own(tool) && (await checks.suspect(turn.sessionId))
}
