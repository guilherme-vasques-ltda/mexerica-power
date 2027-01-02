// Mexerica: a model provider on this computer, for connections by key. It lists its models and
// answers `SAY:<word>` with that word, after `RUN:<command>;` ran in the terminal when asked to. A
// message with a list of steps (mexerica-ai-steps.ts) has them done instead.
import { createServer } from 'node:http'

import { nextStep } from './mexerica-ai-steps.ts'
import { freePorts } from './processes.ts'

type Message = { role: string; content?: unknown }
export type KeyRequest = {
  key: string
  model: string
  text: string
  messages: Message[]
  tools: string[]
}

const afterLast = (text: string, mark: string) =>
  text.includes(mark) ? text.slice(text.lastIndexOf(mark) + mark.length) : undefined

export async function startKeyAi(models: string[]) {
  const [port] = await freePorts(1)
  const requests: KeyRequest[] = []
  /** What a rehearsal has it say to a whole conversation, instead of the rules above. */
  const script: {
    say?: (conversation: string) => string | undefined
    /** While it is pending, no answer comes. */
    hold?: Promise<unknown>
  } = {}
  const server = createServer((request, response) => {
    let body = ''

    request.on('data', (part) => {
      body += String(part)
    })
    const respond = () => {
      if (request.url === '/v1/models')
        return response
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ data: models.map((id) => ({ id })) }))
      const { messages, model, stream, tools } = JSON.parse(body) as {
        messages: Message[]
        model: string
        stream?: boolean
        tools?: { function: { name: string } }[]
      }
      const asked = messages.findLastIndex(({ role }) => role === 'user')
      const text = JSON.stringify(messages[asked]?.content)
      const command = afterLast(text, 'RUN:')?.split(';')[0]
      const ran = messages.slice(asked).some(({ role }) => role === 'tool')
      const said = script.say?.(JSON.stringify(messages))
      const step = said === undefined && text.includes('E2E_STEPS') ? nextStep(messages) : undefined
      const call = step?.tool
        ? { name: step.tool, args: step.args }
        : said === undefined && command && !ran && { name: 'bash', args: { command } }
      const message = call
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: `call_${String(requests.length)}`,
                type: 'function',
                function: { name: call.name, arguments: JSON.stringify(call.args) },
              },
            ],
          }
        : {
            role: 'assistant',
            content:
              said ?? step?.text ?? /^[\w-]+/u.exec(afterLast(text, 'SAY:') ?? '')?.[0] ?? 'ok',
          }
      const finish = call ? 'tool_calls' : 'stop'
      const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 }

      requests.push({
        key: String(request.headers.authorization),
        model,
        text: JSON.stringify(messages),
        messages,
        tools: (tools ?? []).map((tool) => tool.function.name),
      })
      if (!stream)
        return response.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: 'e2e',
            object: 'chat.completion',
            created: 1,
            model,
            choices: [{ index: 0, message, finish_reason: finish }],
            usage,
          }),
        )
      const chunk = (part: object) =>
        `data: ${JSON.stringify({ id: 'e2e', object: 'chat.completion.chunk', created: 1, model, ...part })}\n\n`

      response
        .writeHead(200, { 'content-type': 'text/event-stream' })
        .end(
          chunk({ choices: [{ index: 0, delta: message, finish_reason: null }] }) +
            chunk({ choices: [{ index: 0, delta: {}, finish_reason: finish }] }) +
            chunk({ choices: [], usage }) +
            'data: [DONE]\n\n',
        )
    }

    request.on('end', () => void (script.hold ?? Promise.resolve()).then(respond))
  })

  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))

  return {
    baseUrl: `http://127.0.0.1:${String(port)}/v1`,
    requests,
    script,
    close: () => server.close(),
  }
}
