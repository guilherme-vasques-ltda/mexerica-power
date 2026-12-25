// Whether a turn has only the person's own words behind it (MEP-1982). What it would replace or keep
// for later turns asks when it read a page, a file or anything else written by others.
import { inSuspectTurn } from '../outside-check/suspect-turn'

import { outsideInTurn } from './outside'

import type { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'

type Turn = { userId: string; teamId: string; sessionId: string; turnKey: string }

const contextOf: typeof resolvePreviewToolContext = async (args) =>
  (
    await import('@/lib/claude-code-preview/preview-tool-context-resolve')
  ).resolvePreviewToolContext(args)

/** What a turn read is only on record for an app that can undo; from any other, nothing is clean. */
export async function cleanTurn(
  turn: Turn,
  deps = { context: contextOf, suspect: inSuspectTurn, outside: outsideInTurn },
  undoes: 'actionUndo' | 'taskUndo' = 'actionUndo',
): Promise<boolean> {
  try {
    const { teamId, userId, sessionId, turnKey } = turn
    const ctx = await deps.context({ teamId, userId, sessionId, conversationOwnerUserId: userId })

    if (ctx.actionUndo !== true || ctx[undoes] !== true || ctx.turnKey !== turnKey) return false

    return !(await deps.suspect(sessionId)) && !(await deps.outside(teamId, turnKey))
  } catch {
    return false
  }
}
