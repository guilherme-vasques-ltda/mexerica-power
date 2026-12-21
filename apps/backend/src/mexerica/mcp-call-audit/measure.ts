const encoder = new TextEncoder()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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

/** Counts and sizes of a tool's arguments; nothing else about them. */
export function measuredArgs(args: unknown): { argCount?: number; argBytes?: number } {
  try {
    return isRecord(args)
      ? {
          argCount: Object.keys(args).length,
          argBytes: encoder.encode(JSON.stringify(args)).length,
        }
      : {}
  } catch {
    return {}
  }
}

export function measuredResult(result: unknown): { resultCount?: number; resultBytes?: number } {
  try {
    return isRecord(result)
      ? {
          resultBytes: encoder.encode(JSON.stringify(result)).length,
          ...(Array.isArray(result.content) ? { resultCount: result.content.length } : {}),
        }
      : {}
  } catch {
    return {}
  }
}

export function safely<T>(work: () => T): T | undefined {
  try {
    return work()
  } catch {
    return undefined
  }
}
