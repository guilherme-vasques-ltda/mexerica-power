// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { SignedIn } from '../account-request.ts'

export type WorkspaceTurn = {
  account: SignedIn
  teamId?: string
  sessionId: string
  runtimeId?: string
  path?: string
}

let validate: ((turn: WorkspaceTurn) => Promise<void>) | undefined
const active = new Set<WorkspaceTurn>()

export function validateWorkspaceTurns(check: typeof validate) {
  validate = check
}

export function workspaceTurnActive(account: SignedIn, teamId: string, sessionId: string) {
  return [...active].some(
    (turn) =>
      turn.account.userId === account.userId &&
      turn.account.api === account.api &&
      turn.teamId === teamId &&
      turn.sessionId === sessionId,
  )
}

export async function beginWorkspaceTurn(turn: WorkspaceTurn) {
  active.add(turn)
  try {
    await validate?.(turn)
  } catch (error) {
    active.delete(turn)
    throw error
  }

  return () => {
    active.delete(turn)
  }
}
