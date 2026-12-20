function mergeChunks(chunks: readonly Uint8Array[], total: number): string {
  const merged = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }

  return new TextDecoder().decode(merged)
}

/**
 * Reads a Web `Response` body stream up to `maxBytes`. On overflow, either aborts (`ok: false`)
 * or cancels the stream and returns the truncated prefix (`truncated: true`).
 */
export async function readStreamWithLimit(
  response: Response,
  maxBytes: number,
  overflowBehavior: 'truncate' | 'abort',
): Promise<{ ok: true; text: string; truncated: boolean } | { ok: false }> {
  if (!response.body) return { ok: true, text: '', truncated: false }
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false

  try {
    for (let step = await reader.read(); !step.done; step = await reader.read()) {
      const value = step.value

      if (value.byteLength === 0) continue

      const remaining = maxBytes - total

      if (value.byteLength > remaining) {
        if (overflowBehavior === 'abort') {
          await reader.cancel()

          return { ok: false }
        }
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining))
          total += remaining
        }
        truncated = true
        await reader.cancel()
        break
      }

      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }

  return { ok: true, text: mergeChunks(chunks, total), truncated }
}
