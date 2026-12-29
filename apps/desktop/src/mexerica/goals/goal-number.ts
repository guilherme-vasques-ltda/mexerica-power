import type { GoalRow } from './contract'

export function currentGoalDistance(
  row: Pick<GoalRow, 'status' | 'deadlineVerified' | 'remaining' | 'history'>,
) {
  if (
    row.history.at(-1)?.value == null ||
    row.status === 'paused' ||
    (row.status === 'expired' && !row.deadlineVerified)
  )
    return null

  return row.remaining
}

export const validGoalNumber = (value: string) =>
  value.trim() !== '' &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) >= 0 &&
  Number(value) <= 1_000_000
