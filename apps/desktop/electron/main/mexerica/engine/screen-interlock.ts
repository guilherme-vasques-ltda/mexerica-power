let pauses = 0
let active: AbortController | undefined

export function pauseScreen() {
  pauses++
  active?.abort()
  let pending = true

  return () => {
    if (pending) pauses--
    pending = false
  }
}

export async function exclusiveScreen<T>(
  signal: AbortSignal,
  run: (stop: AbortSignal) => Promise<T>,
) {
  if (pauses || active) throw new Error('Screen unavailable.')
  const request = new AbortController()

  active = request
  const stop = AbortSignal.any([signal, request.signal, AbortSignal.timeout(12_000)])

  try {
    stop.throwIfAborted()
    const result = await run(stop)

    stop.throwIfAborted()

    return result
  } finally {
    request.abort()
    active = undefined
  }
}
