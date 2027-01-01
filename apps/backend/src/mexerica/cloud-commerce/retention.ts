export function validateCloudRetentionReminders(remindBeforeMs: number[], keepMs: number) {
  if (
    !Array.isArray(remindBeforeMs) ||
    !remindBeforeMs.length ||
    !Number.isSafeInteger(keepMs) ||
    keepMs <= 0 ||
    remindBeforeMs.some((time) => !Number.isSafeInteger(time) || time <= 0 || time >= keepMs) ||
    new Set(remindBeforeMs).size !== remindBeforeMs.length
  )
    throw new RangeError('Cloud retention reminders must be unique and between zero and keepMs')

  return [...remindBeforeMs].sort((a, b) => a - b)
}
