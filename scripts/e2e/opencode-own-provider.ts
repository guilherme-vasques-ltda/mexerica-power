// Mexerica: a simulated AI of the person's own for OpenCode, on this computer, and the settings that
// name it. A message's E2E_STEPS say what it does (mexerica-ai-steps.ts); every request is kept.
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { nextStep } from './mexerica-ai-steps.ts'

import type { AddressInfo } from 'node:net'

type Message = { role: string; content?: unknown }

export async function startOwnProvider() {
  const requests: { messages: Message[] }[] = []
  const server = createServer(async (request, response) => {
    let text = ''

    for await (const chunk of request) text += String(chunk)
    if (!request.url?.endsWith('/chat/completions')) return response.writeHead(404).end()
    const body = JSON.parse(text) as { messages: Message[]; tools?: unknown[] }
    // OpenCode also asks for a title, with no tools; that is not a turn.
    const step = body.tools?.length ? nextStep(body.messages) : { text: 'Title' }

    if (body.tools?.length) requests.push(body)
    if (step.delayMs) await sleep(step.delayMs)
    const chunk = (delta: object, reason: string | null) =>
      `data: ${JSON.stringify({ id: 'e2e', created: 1, model: 'e2e', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`

    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.end(
      `${chunk({ role: 'assistant', content: step.text }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`,
    )
  }).listen(0, '127.0.0.1')

  await once(server, 'listening')
  const baseURL = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`

  return {
    requests,
    /** OpenCode's own settings in `home`, as the person wrote them. */
    settings(home: string) {
      const folder = join(home, '.config', 'opencode')

      mkdirSync(folder, { recursive: true })
      writeFileSync(
        join(folder, 'opencode.json'),
        JSON.stringify({
          model: 'own/e2e',
          provider: {
            own: {
              npm: '@ai-sdk/openai-compatible',
              name: 'Own',
              options: { baseURL, apiKey: 'e2e' },
              models: { e2e: { name: 'e2e', tool_call: true } },
            },
          },
        }),
      )
    },
  }
}
