// Checks what a connected service answered before the Bot gets it. On a server without the check the
// reply passes through untouched, stream and all.
import { textsOf } from '@/mexerica/outside-signals/tool-result'

import { warningBlock } from './warning'
import { readCheck } from './wiring'

import type { ReadCheck, Reader } from './wiring'

type Fields = Record<string, unknown>

/** A longer reply goes on unchecked rather than being held in memory. */
const MAX_CHARS = 4 * 1024 * 1024
const EVENT_END = /\r?\n\r?\n/u

const fieldsOf = (value: unknown): Fields | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined

/** A tool result, with the warning first when part of it reads like an order. */
export async function checkedResult<T extends { content?: unknown }>(
  result: T,
  check: ReadCheck,
): Promise<T> {
  const { content } = result

  if (!Array.isArray(content) || !check.on()) return result
  await check.noteAddresses(result, 'service')
  if (!(await check.suspicious(textsOf(result)))) return result

  return { ...result, content: [warningBlock(), ...(content as unknown[])] }
}

async function checkedMessage(message: unknown, check: ReadCheck): Promise<unknown> {
  if (Array.isArray(message))
    return Promise.all(message.map((one: unknown) => checkedMessage(one, check)))
  const fields = fieldsOf(message)
  const result = fieldsOf(fields?.result)

  if (!result) return message
  const checked = await checkedResult(result, check)

  return checked === result ? message : { ...fields, result: checked }
}

/** The payload to send on, or the same text when nothing changed or it is not JSON. */
async function checkedPayload(text: string, check: ReadCheck): Promise<string> {
  try {
    const message = JSON.parse(text) as unknown
    const checked = await checkedMessage(message, check)

    return checked === message || JSON.stringify(checked) === JSON.stringify(message)
      ? text
      : JSON.stringify(checked)
  } catch {
    return text
  }
}

async function checkedEvent(event: string, check: ReadCheck): Promise<string> {
  const lines = event.split(/\r?\n/u)
  const data = lines
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')

  if (!data) return event
  const checked = await checkedPayload(data, check)

  return checked === data
    ? event
    : [...lines.filter((line) => !line.startsWith('data:')), `data: ${checked}`].join('\n')
}

function checkedEvents(body: ReadableStream<Uint8Array>, check: ReadCheck) {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  // Kept in pieces and joined only when an event may have ended, so a long one is not read again
  // at every piece.
  let pieces: string[] = []
  let size = 0
  let edge = ''
  let passing = false

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      async transform(chunk, controller) {
        if (passing) {
          controller.enqueue(chunk)

          return
        }
        const piece = decoder.decode(chunk, { stream: true })
        const ended = EVENT_END.test(edge + piece)

        pieces.push(piece)
        size += piece.length
        edge = (edge + piece).slice(-3)
        if (ended) {
          let pending = pieces.join('')

          for (let end = EVENT_END.exec(pending); end; end = EVENT_END.exec(pending)) {
            const event = pending.slice(0, end.index)

            pending = pending.slice(end.index + end[0].length)
            controller.enqueue(encoder.encode(`${await checkedEvent(event, check)}${end[0]}`))
          }
          pieces = [pending]
          size = pending.length
          edge = pending.slice(-3)
        }
        if (size <= MAX_CHARS) return
        passing = true
        controller.enqueue(encoder.encode(pieces.join('')))
        pieces = []
      },
      async flush(controller) {
        const pending = pieces.join('') + decoder.decode()

        if (pending) controller.enqueue(encoder.encode(await checkedEvent(pending, check)))
      },
    }),
  )
}

/** `call` with its answer checked for the agent that asked. */
export const withCheck =
  <A extends { agent: Reader }>(call: (args: A) => Promise<Response>) =>
  async (args: A) =>
    checkedMcpAnswer(await call(args), readCheck(args.agent))

export async function checkedMcpAnswer(response: Response, check: ReadCheck): Promise<Response> {
  if (!response.ok || !response.body || !check.on()) return response
  const type = response.headers.get('content-type')?.toLowerCase() ?? ''
  const { status } = response
  const headers = new Headers(response.headers)

  headers.delete('content-length')
  if (type.includes('text/event-stream'))
    return new Response(checkedEvents(response.body, check), { status, headers })
  if (!type.includes('application/json')) return response
  const text = await response.text()

  return new Response(text.length > MAX_CHARS ? text : await checkedPayload(text, check), {
    status,
    headers,
  })
}
