/** Runs the audit's own work after the call's turn, and never lets it throw into the call. */
export function deferAudit(work: () => unknown) {
  setImmediate(() => {
    try {
      void Promise.resolve(work()).catch(() => undefined)
    } catch {
      return
    }
  })
}

export function safely<T>(work: () => T): T | undefined {
  try {
    return work()
  } catch {
    return undefined
  }
}
