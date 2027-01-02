// A tool call's reply on its way to the Agent: passed on byte for byte, and replaced by a clear
// error when the connection ends before the answer is whole.
import { answersCall, cutCallReply } from './mcp-cut-reply'

import type { CutApp } from './mcp-cut-reply'

/** Far above any real tool result; a JSON reply is held to be checked before it is sent on. */
const MAX_JSON_BYTES = 32 * 1024 * 1024
const EVENT_END = /\r?\n\r?\n/u

type Call = { id: string | number; app: CutApp; locale: string }

/** The `data` of one event, read from its bytes. */
function messageOf(event: string): unknown {
  const data = Buffer.from(event, 'latin1')
    .toString('utf8')
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')

  try {
    return JSON.parse(data) as unknown
  } catch {
    return undefined
  }
}

/** Only whole events go on, so a piece of one is never glued to what comes after it. */
function guardEvents(body: ReadableStream<Uint8Array>, { id, app, locale }: Call) {
  const reader = body.getReader()
  // latin1 keeps one character per byte, so what is sent on is exactly what arrived.
  let pending = ''
  let answered = false
  // A server that numbers its events may close early for the client to come back for the rest.
  let resumable = false

  const take = (event: string) => {
    answered ||= answersCall(messageOf(event), id)
    resumable ||= /(?:^|\n)id:/u.test(event)

    return Buffer.from(event, 'latin1')
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        let chunk: Uint8Array | undefined
        let failed = false

        try {
          chunk = (await reader.read()).value
        } catch {
          failed = true
        }
        if (!chunk) {
          const whole = pending && answersCall(messageOf(pending), id)

          if (whole) controller.enqueue(take(`${pending}\n\n`))
          else if (!answered && (failed || pending || !resumable))
            controller.enqueue(
              Buffer.from(`data: ${JSON.stringify(cutCallReply(id, app, locale))}\n\n`),
            )
          controller.close()

          return
        }
        pending += Buffer.from(chunk).toString('latin1')
        let sent = false

        for (let end = EVENT_END.exec(pending); end; end = EVENT_END.exec(pending)) {
          const length = end.index + end[0].length

          controller.enqueue(take(pending.slice(0, length)))
          pending = pending.slice(length)
          sent = true
        }
        if (sent) return
      }
    },
    cancel: (reason) => reader.cancel(reason),
  })
}

async function guardJson(response: Response, { id, app, locale }: Call) {
  const chunks: Uint8Array[] = []
  let size = 0

  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength
      if (size > MAX_JSON_BYTES) throw new Error('MCP reply too large')
      chunks.push(chunk)
    }
    const body = Buffer.concat(chunks)

    JSON.parse(body.toString('utf8'))

    return new Response(body, { status: response.status, headers: response.headers })
  } catch {
    return Response.json(cutCallReply(id, app, locale))
  }
}

/** `response` as the reply to a tool call; anything that is not one goes through untouched. */
export async function guardCutReply(
  response: Response,
  call: Omit<Call, 'id'> & { id: string | number | undefined },
): Promise<Response> {
  const { id } = call

  if (id === undefined || !response.ok || !response.body) return response
  const type = response.headers.get('content-type')?.toLowerCase() ?? ''
  const { status, headers } = response

  if (type.includes('text/event-stream'))
    return new Response(guardEvents(response.body, { ...call, id }), { status, headers })
  if (type.includes('application/json')) return guardJson(response, { ...call, id })

  return response
}
