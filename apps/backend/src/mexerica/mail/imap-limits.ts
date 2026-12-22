// How much of an answer the IMAP library may turn into objects. Its own limits count what arrives, but
// a few characters can stand for millions of messages ("1:9000000").
import type { ImapFlow } from 'imapflow'

/** Values one request may get back. A page of 50 messages with 1,000 recipients each still fits. */
const VALUES = 300_000
/** Message numbers one search may name in sets. */
const MESSAGES = 1_000_000
/** How long answers may be read before other people's requests get a turn. */
const TURN_MS = 20

type Value = { value?: unknown; section?: unknown } | Value[] | null | undefined
type Answer = { attributes?: Value[] }
type Handler = (answer: Answer) => Promise<unknown>
type Options = { untagged?: Record<string, Handler> }

/** The parts of the library used here that it does not list in its types. */
type Inner = {
  exec: (
    command: string,
    attributes: unknown,
    options?: Options,
  ) => Promise<{ response: Answer; next: () => void }>
  handleResponse: (data: unknown) => Promise<boolean>
  untaggedVanished: () => Promise<void>
}

/** How many messages a set such as `1:3,5` names. */
function named(set: string) {
  let count = 0

  for (const part of set.split(',')) {
    const [first, last = first] = part.split(':').map(Number)

    count += Math.abs(last! - first!) + 1 || 0
  }

  return count
}

function sizeOf(answer: Answer, sets: boolean) {
  const left: unknown[] = [answer.attributes]
  let size = 0

  while (left.length) {
    const next = left.pop()

    size++
    if (Array.isArray(next)) for (const each of next) left.push(each)
    else if (next && typeof next === 'object') {
      const { value, section } = next as { value?: unknown; section?: unknown }

      if (section) left.push(section)
      if (sets && typeof value === 'string') size += named(value)
    }
  }

  return size
}

/** Closes the connection when one request gets too much back, and never keeps the server busy for long. */
export function limitAnswers(client: ImapFlow) {
  const inner = client as unknown as Inner
  const exec = inner.exec.bind(client)
  const handleResponse = inner.handleResponse.bind(client)
  let turn = 0

  inner.handleResponse = async (data) => {
    if (performance.now() - turn > TURN_MS) {
      await new Promise((resolve) => {
        setImmediate(resolve)
      })
      turn = performance.now()
    }

    return handleResponse(data)
  }

  // Lists of removed messages come only to those who ask for them, and nothing here does.
  inner.untaggedVanished = async () => {}
  inner.exec = async (command, attributes, options = {}) => {
    // The new numbers of moved messages are not used, so they are not read.
    if (/\b(?:MOVE|COPY)$/u.test(command)) {
      const done = await exec(command, attributes, { ...options, untagged: {} })

      done.response.attributes = []

      return done
    }
    const untagged = Object.fromEntries(
      Object.entries(options.untagged ?? {}).map(([name, handle]): [string, Handler] => {
        const sets = name === 'ESEARCH'
        let left = sets ? MESSAGES : VALUES

        return [
          name,
          async (answer) => {
            left -= sizeOf(answer, sets)
            if (left < 0) client.close()
            else await handle(answer)
          },
        ]
      }),
    )

    return exec(command, attributes, { ...options, untagged })
  }
}
