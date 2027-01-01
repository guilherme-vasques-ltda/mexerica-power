// Mexerica: the AI of pi-installed-move.ts, a model provider on this computer that a connection by key
// points at. It does what the message says (mexerica-ai-steps.ts) and keeps what it was sent.
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { nextStep } from './mexerica-ai-steps.ts'
import { artifacts, freePorts } from './processes.ts'

import type { Step } from './mexerica-ai-steps.ts'

type Message = { role: string; content?: unknown }
export type Asked = { key: string; model: string; messages: Message[] }

const TOOLS = 'mcp__nuphos_tools__'
const STEPS = /E2E_STEPS\[.*?E2E_END/gsu

const textOf = (content: unknown) => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''

  return content.map((part: { text?: string }) => part.text ?? '').join('\n')
}

function acknowledge(messages: Message[], said: string, number: string, done: Set<string>): Step {
  const channelId = /channelId ([0-9a-f-]{36})/u.exec(JSON.stringify(messages))![1]

  done.add(said)

  return {
    tool: `${TOOLS}channel_post`,
    args: { label: 'Reply', channelId, text: `REPLY-${number}` },
  }
}

// The built-in AI hands earlier messages over with the new one, their steps included: only the
// newest steps count, and once they ended they do not run again.
function newest(messages: Message[], done: Set<string>) {
  const asked = messages.findLastIndex(({ role }) => role === 'user')
  const said = textOf(messages[asked]?.content)
  const blocks = said.match(STEPS) ?? []
  const block = blocks.at(-1)

  const answered = /was answered\..*?YES-(\d\d)\s+Continue/su.exec(said)

  // Like a real Agent, it says in the chat that it got the answer; else the app asks it again.
  if (!block && answered && !done.has(said)) return acknowledge(messages, said, answered[1]!, done)
  if (!block || done.has(block)) return { text: 'ok' }
  const rest = blocks.slice(0, -1).reduce((text, old) => text.replace(old, ''), said)
  const step = nextStep(messages.map((m, i) => (i === asked ? { ...m, content: rest } : m)))

  if (!step.tool) done.add(block)

  return step
}

export async function startMoveAi(models: string[]) {
  const [port] = await freePorts(1)
  const requests: Asked[] = []
  const done = new Set<string>()
  const server = createServer((request, response) => {
    let body = ''

    request.on('data', (part) => {
      body += String(part)
    })
    request.on('end', () => {
      // The app takes a key as proved only when the list is refused without one.
      if (!request.headers.authorization) return void response.writeHead(401).end()
      if (request.method !== 'POST')
        return response
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ data: models.map((id) => ({ id })) }))
      const { messages, model, stream, tools } = JSON.parse(body) as {
        messages: Message[]
        model: string
        stream?: boolean
        tools?: { function: { name: string } }[]
      }

      const got = { key: String(request.headers.authorization).slice(-4), model, messages }

      appendFileSync(join(artifacts, 'own-key-ai.jsonl'), `${JSON.stringify(got)}\n`)
      // The app also asks without tools, to suggest what the person types next: not a turn.
      if (tools?.length)
        requests.push({ key: String(request.headers.authorization), model, messages })
      const step = tools?.length ? newest(messages, done) : { text: 'ok' }
      // The built-in AI names the app's tools bare; Pi names them after their server.
      const bare = step.tool?.replace(TOOLS, '')
      const named = tools?.some((tool) => tool.function.name === step.tool)
      const name = named ? step.tool : bare
      const args = { ...(step.args as Record<string, unknown>) }

      // Only the server's tools take a label; the built-in AI's refuse it.
      if (!named) delete args.label
      const message = step.tool
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: `call_${String(requests.length)}`,
                type: 'function',
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          }
        : { role: 'assistant', content: step.text ?? 'ok' }
      const finish = step.tool ? 'tool_calls' : 'stop'
      const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 }
      const base = { id: 'e2e', created: 1, model }

      if (!stream)
        return response.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            ...base,
            object: 'chat.completion',
            choices: [{ index: 0, message, finish_reason: finish }],
            usage,
          }),
        )
      const chunk = (part: object) =>
        `data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', ...part })}\n\n`

      response
        .writeHead(200, { 'content-type': 'text/event-stream' })
        .end(
          `${
            chunk({ choices: [{ index: 0, delta: message, finish_reason: null }] }) +
            chunk({ choices: [{ index: 0, delta: {}, finish_reason: finish }] }) +
            chunk({ choices: [], usage })
          }data: [DONE]\n\n`,
        )
    })
  })

  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  server.unref()

  return { requests, baseUrl: `http://127.0.0.1:${String(port)}/v1` }
}
