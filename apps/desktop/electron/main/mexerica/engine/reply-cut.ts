/** Whether the model stopped its last message at the output limit instead of ending it (MEP-1781). */
export function replyCut(history: readonly unknown[]) {
  const last = history.at(-1)

  return (
    typeof last === 'object' &&
    last !== null &&
    'stopReason' in last &&
    last.stopReason === 'length'
  )
}
