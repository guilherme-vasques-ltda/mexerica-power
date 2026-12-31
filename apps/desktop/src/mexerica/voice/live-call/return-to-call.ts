import type { CallState } from './state'

export type ReturnToCallDeps = {
  call: () => CallState | null
  currentTeamId: () => string | undefined
  /** A fresh answer from the server: this account can still open that conversation. */
  confirmAccess: (sessionId: string, teamId: string) => Promise<boolean>
  open: (sessionId: string, teamId: string) => void
  refused: () => void
}

/**
 * Goes back to the conversation the call belongs to, without touching the call. Nothing opens
 * when the call ended or the window changed team while the server was answering.
 */
export async function returnToCall(deps: ReturnToCallDeps): Promise<void> {
  const target = deps.call()
  const teamId = target?.teamId ?? deps.currentTeamId()

  if (!target || target.phase === 'ended' || !teamId) return
  const allowed =
    deps.currentTeamId() === teamId && (await deps.confirmAccess(target.sessionId, teamId))
  const call = deps.call()

  if (!call || call.phase === 'ended' || call.sessionId !== target.sessionId) return
  if (!allowed || deps.currentTeamId() !== teamId) return deps.refused()
  deps.open(target.sessionId, teamId)
}
