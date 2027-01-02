// MEP-2726. Only the signed-in owner of this computer, one reviewed round at a time.
// The remote caller never supplies a directory, file content or an arbitrary undo request.
import { randomUUID } from 'node:crypto'

import type { UndoPreview } from '../../../shared/mexerica/turn-undo-screen.ts'
import type { checkpointUndo } from './undo.ts'

type Api = ReturnType<typeof checkpointUndo>
type Ticket = { scope: string; until: number; preview: UndoPreview; checkpointId: string }

export function remoteHistory(
  undo: Api,
  account: () => { userId?: string | null; epoch: number },
  now = Date.now,
  downloads?: string,
) {
  const tickets = new Map<string, Ticket>()

  return async (input: Record<string, unknown>) => {
    const { userId, teamId, sessionId, runtimeId, action, ticket, rels } = input
    const ctx = account()

    if (
      !ctx.userId ||
      ctx.userId !== userId ||
      typeof teamId !== 'string' ||
      !teamId ||
      typeof runtimeId !== 'string' ||
      !runtimeId ||
      typeof sessionId !== 'string' ||
      !sessionId
    )
      return null
    const scope = JSON.stringify([ctx.epoch, userId, teamId, sessionId, runtimeId])
    const valid = () => account().epoch === ctx.epoch && account().userId === userId

    if (action === 'historyPreview') {
      const checkpointId = await undo.latestForTeam(sessionId, teamId)

      if (!valid()) return null
      if (!checkpointId) return { restorable: [], skipped: [], turns: [] }
      const preview = await undo.preview(sessionId, [checkpointId])

      if (!valid() || preview.turns.length !== 1 || JSON.stringify(preview).length > 150000)
        return null
      for (const [key, entry] of tickets) if (entry.until <= now()) tickets.delete(key)
      if (tickets.size >= 32) tickets.delete([...tickets.keys()][0] ?? '')
      const key = randomUUID()

      tickets.set(key, { scope, until: now() + 120000, preview, checkpointId })

      return { ...preview, ticket: key, ...(downloads && { canCopy: true }) }
    }
    if (
      (action !== 'historyRestore' && action !== 'historyCopy') ||
      typeof ticket !== 'string' ||
      !Array.isArray(rels) ||
      !rels.length ||
      rels.length > 100
    )
      return null
    const held = tickets.get(ticket)

    if (held?.scope !== scope || held.until <= now()) return null
    tickets.delete(ticket)
    const allowed = new Set(held.preview.restorable.map((item) => item.rel))

    if (!rels.every((rel) => typeof rel === 'string' && allowed.has(rel))) return null
    if ((await undo.latestForTeam(sessionId, teamId)) !== held.checkpointId) return null
    const ids = [held.checkpointId]
    const fresh = await undo.preview(sessionId, ids)

    if (!valid() || held.until <= now() || JSON.stringify(fresh) !== JSON.stringify(held.preview))
      return null

    if (action === 'historyCopy') {
      if (!downloads) return null

      return undo.copyRound(
        sessionId,
        teamId,
        held.checkpointId,
        rels,
        downloads,
        () => valid() && held.until > now(),
      )
    }

    return undo.restore(sessionId, ids, rels)
  }
}
