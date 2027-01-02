// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const isWorkId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(value)

const COVERED =
  'Nothing ran. [redacted] stands for text the screen hides. Do not write it back; leave this change to the person.'

export function replacementProblem(
  steps: readonly (Record<string, unknown> | null)[],
  supported?: boolean,
) {
  const covered = (step: Record<string, unknown>) =>
    typeof step.text === 'string' && /\[redacted\]/iu.test(step.text)

  for (const step of steps) {
    if (step?.action === 'write_file' && covered(step)) return COVERED
    if (!step || !Object.hasOwn(step, 'replace')) continue
    if (!supported || step.action !== 'type' || step.replace !== true)
      return 'Nothing ran. Only a type on Windows takes replace. Leave it out here.'
    if (covered(step)) return COVERED
  }
}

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
