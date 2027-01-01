// A session token never reaches the page. The answer is passed on as it arrives; only an end that
// could be the start of a token waits for the next piece.

// The shape of `lib/identity/sessions.ts`: the prefix and a long random text. The prefix alone is
// inside everyday words ("menus_").
const TOKEN = /nus_[\w-]{32}/u
const MAYBE = /(?:n|nu|nus|nus_[\w-]{0,31})$/u

export const holdsToken = (text: string) => TOKEN.test(text)

export function guardStream(
  body: ReadableStream<Uint8Array>,
  onToken: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let held = Buffer.alloc(0)

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { value, done } = await reader.read()

        if (done) {
          if (held.length) controller.enqueue(held)
          controller.close()

          return
        }
        const bytes = held.length ? Buffer.concat([held, value]) : Buffer.from(value)
        // Byte for byte, so positions in the text are positions in the bytes.
        const text = bytes.toString('latin1')

        if (holdsToken(text)) {
          await reader.cancel().catch(() => undefined)
          onToken()
          controller.error(new Error('The answer carried a session token'))

          return
        }
        const keep = MAYBE.exec(text.slice(-36))?.[0].length ?? 0

        held = bytes.subarray(bytes.length - keep)
        if (bytes.length > keep) {
          controller.enqueue(bytes.subarray(0, bytes.length - keep))

          return
        }
      }
    },
    cancel: (reason) => reader.cancel(reason),
  })
}
