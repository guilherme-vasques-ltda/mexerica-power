/**
 * How long one upload may take to send its bytes. Past it the body fails, so nothing is published
 * after the clean-up, which waits twice as long, has dropped the record.
 */
export const UPLOAD_DEADLINE_MS = 30 * 60 * 1000

export function withDeadline(
  body: ReadableStream<Uint8Array>,
  ms = UPLOAD_DEADLINE_MS,
): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  const ends = Date.now() + ms
  let timer: ReturnType<typeof setTimeout> | undefined

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('The upload took too long')),
          Math.max(0, ends - Date.now()),
        )
      })

      try {
        const { done, value } = await Promise.race([reader.read(), late])

        if (done) controller.close()
        else controller.enqueue(value)
      } catch (error) {
        await reader.cancel().catch(() => {})
        controller.error(error)
      } finally {
        clearTimeout(timer)
      }
    },
    cancel: (reason) => reader.cancel(reason),
  })
}
