// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Reads a text/event-stream Response and yields parsed JSON payloads from `data:` frames. */
export async function consumeSseJson(
  response: Response,
  onEvent: (payload: Record<string, unknown>) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.body) return
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      if (signal?.aborted) break
      const { value, done } = await reader.read()

      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const chunks = buffer.split(/\r?\n\r?\n/)

      buffer = chunks.pop() ?? ''
      for (const chunk of chunks) {
        const dataLines = chunk
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())

        if (dataLines.length === 0) continue
        const raw = dataLines.join('\n').trim()

        if (!raw || raw === '[DONE]') continue
        try {
          const parsed = JSON.parse(raw) as unknown

          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            onEvent(parsed as Record<string, unknown>)
          }
        } catch {
          // Ignore malformed keepalive frames.
        }
      }
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // Already closed.
    }
  }
}
