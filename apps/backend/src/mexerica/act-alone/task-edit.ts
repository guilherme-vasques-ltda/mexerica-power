// My tasks: when a Bot's write asks, and whether an edit ran without a card (MEP-1983).
import { getSessionBypass } from '@/lib/agent/auto-mode/store'

import { todoistSyncs } from '../todoist/store'

import { cleanTurn } from './clean-turn'
import { asksFirst } from './store'

import type { Scope } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** An edit replaces what is saved: only an app that shows its undo lets it run without a card. */
export const editsTaskAlone = (turn: Parameters<typeof cleanTurn>[0]) =>
  cleanTurn(turn, undefined, 'taskUndo')

/**
 * Whether what is written in My tasks also goes out to the person's Todoist. A paused sync counts:
 * what changes meanwhile is sent once it goes on. Only turning it off forgets it.
 */
const reachesTodoist = async ({ teamId, userId }: Scope) =>
  (await todoistSyncs().findOne({ teamId, userId }, { projection: { _id: 1 } })) !== null

/** Who asked to decide is asked, and so is who keeps My tasks in sync with a service outside. */
export const tasksAsk = async (scope: Scope) =>
  (await asksFirst(scope, 'task')) || (await reachesTodoist(scope))

/** Whether nobody answered a card for this edit, as the history tells it. */
export async function taskEditedAlone(ctx: PreviewToolContext): Promise<boolean> {
  const { sessionId, userId, turnKey } = ctx

  if (await tasksAsk(ctx).catch(() => true)) return false

  return (
    (await getSessionBypass(sessionId, userId).catch(() => false)) ||
    (turnKey !== undefined && (await editsTaskAlone({ ...ctx, turnKey })))
  )
}
