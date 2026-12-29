export const validGoalNumber = (value: string) =>
  value.trim() !== '' &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) >= 0 &&
  Number(value) <= 1_000_000
