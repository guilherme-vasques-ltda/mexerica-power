export const TODO_ADOPTION_NUDGE_AFTER_TOOL_CALLS = 3
export const MAX_CONSECUTIVE_EMPTY_FOLLOWUPS = 2

export type TodoStatus = 'pending' | 'in_progress' | 'requires_user_auth' | 'done'

export function todoStatus(todo: { status?: TodoStatus; doneAt?: Date }): TodoStatus {
  if (todo.doneAt) return 'done'

  return todo.status === 'requires_user_auth' || todo.status === 'in_progress'
    ? todo.status
    : 'pending'
}

export function adoptionNudge(
  state: { calls: number; reminded: boolean },
  hasOpenList: boolean,
): { calls: number; reminded: boolean; remind: boolean } {
  if (hasOpenList) return { calls: 0, reminded: false, remind: false }
  if (state.reminded) return { ...state, remind: false }
  const calls = state.calls + 1
  const remind = calls >= TODO_ADOPTION_NUDGE_AFTER_TOOL_CALLS

  return { calls, reminded: remind, remind }
}

export function automaticFollowupStop(
  waitingForLogin: boolean,
  consecutiveEmptyFollowups: number,
): 'requires_user_auth' | 'no_tool_progress' | undefined {
  if (waitingForLogin) return 'requires_user_auth'
  if (consecutiveEmptyFollowups >= MAX_CONSECUTIVE_EMPTY_FOLLOWUPS) return 'no_tool_progress'
}
