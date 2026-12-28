const FETCH_TIMEOUT_MS = 30_000

/** A provider's bounded `fetch`: a timeout becomes its API error 504, a transport failure 502. */
export function providerFetch(
  label: string,
  ApiError: new (status: number, message: string) => Error,
): (url: string, init: RequestInit) => Promise<Response> {
  return async (url, init) => {
    try {
      return await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
    } catch (e) {
      const name = (e as { name?: string }).name

      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new ApiError(504, `${label} request timed out after ${String(FETCH_TIMEOUT_MS)}ms`)
      }
      const message = e instanceof Error ? e.message : 'unknown transport error'

      throw new ApiError(502, `${label} request failed: ${message}`)
    }
  }
}
