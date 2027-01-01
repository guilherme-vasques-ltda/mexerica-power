// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const isWorkId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(value)

/** A call that only asks how work already started is doing: it can start nothing. */
export function onlyAsksForWork(input: unknown) {
  if (!input || typeof input !== 'object') return false
  const { work, device, ...rest } = input as Record<string, unknown>

  return (
    isWorkId(work) &&
    (device === undefined || typeof device === 'string') &&
    Object.keys(rest).length === 0
  )
}
