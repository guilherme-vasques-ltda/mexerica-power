// My tasks: when a Bot's write asks, and whether an edit ran without a card (MEP-1983).
import { getSessionBypass } from '@/lib/agent/auto-mode/store'

import { cleanTurn } from './clean-turn'
import { asksFirst } from './store'

import type { Scope } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** An edit replaces what is saved: only an app that shows its undo lets it run without a card. */
export const editsTaskAlone = (turn: Parameters<typeof cleanTurn>[0]) =>
  cleanTurn(turn, undefined, 'taskUndo')

export const tasksAsk = (scope: Scope) => asksFirst(scope, 'task')

/** Whether nobody answered a card for this edit, as the history tells it. */
export async function taskEditedAlone(ctx: PreviewToolContext): Promise<boolean> {
  const { sessionId, userId, turnKey } = ctx

  if (await tasksAsk(ctx).catch(() => true)) return false

  return (
    (await getSessionBypass(sessionId, userId).catch(() => false)) ||
    (turnKey !== undefined && (await editsTaskAlone({ ...ctx, turnKey })))
  )
}
