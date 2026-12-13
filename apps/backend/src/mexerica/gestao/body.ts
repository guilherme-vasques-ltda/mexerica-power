// Reading a request body without trusting its declared length.

/** The body, read as it arrives and dropped past the limit, chunked or not; null when too big. */
export async function readLimited(request: Request, max: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader()

  if (!reader) return new Uint8Array()
  const parts: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array }

    if (done || !value) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()

      return null
    }
    parts.push(value)
  }
  const body = new Uint8Array(size)
  let at = 0

  for (const part of parts) {
    body.set(part, at)
    at += part.byteLength
  }

  return body
}
