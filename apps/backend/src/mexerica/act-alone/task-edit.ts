// When an edit in My tasks the person asked for needs no card (MEP-1983). It replaces what they saved,
// so a turn that read a page, a file or anything else written by others still asks.
import { inSuspectTurn } from '../outside-check/suspect-turn'

import { outsideInTurn } from './outside'

import type { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'

type Turn = { userId: string; teamId: string; sessionId: string; turnKey: string }

const contextOf: typeof resolvePreviewToolContext = async (args) =>
  (
    await import('@/lib/claude-code-preview/preview-tool-context-resolve')
  ).resolvePreviewToolContext(args)

/** What a turn read is only on record for an app that can undo; from any other, the edit asks. */
export async function taskEditsAlone(
  turn: Turn,
  deps = { context: contextOf, suspect: inSuspectTurn, outside: outsideInTurn },
): Promise<boolean> {
  try {
    const { teamId, userId, sessionId, turnKey } = turn
    const ctx = await deps.context({ teamId, userId, sessionId, conversationOwnerUserId: userId })

    if (ctx.actionUndo !== true || ctx.turnKey !== turnKey) return false

    return !(await deps.suspect(sessionId)) && !(await deps.outside(teamId, turnKey))
  } catch {
    return false
  }
}
