// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The fixture agent's side: hands a turn of the run to whoever answers through `bridge.mjs`, and
// calls the product's own tools for them. Files in a folder are the whole transport.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { exchange } from '../fixture-mcp.mjs'

const POLL_MS = 40
const TURN_MS = 290_000

export function put(path, value) {
  writeFileSync(`${path}.part`, JSON.stringify(value))
  renameSync(`${path}.part`, path)
}

export const get = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null)

/** The report of a list of steps, however the tool wrote it. */
function reportOf(message) {
  const result = message?.result

  if (result?.structuredContent) return result.structuredContent
  try {
    return JSON.parse(result?.content?.find(({ type }) => type === 'text')?.text)
  } catch {
    return null
  }
}

export async function requestTurn(sessionId, text, send) {
  const root = join(dirname(process.env.E2E_ACP_LOG ?? '.'), 'requests')
  const asked = get(join(root, 'asked.json'))

  if (!asked || !text.includes(asked.ask)) return null
  const folder = join(root, asked.key)

  if (existsSync(join(folder, 'turn.json'))) return { stopReason: 'end_turn' }
  mkdirSync(folder, { recursive: true })
  const note = (entry) =>
    appendFileSync(
      join(folder, 'events.jsonl'),
      `${JSON.stringify({ at: Date.now(), ...entry })}\n`,
    )
  const { result } = await exchange(sessionId, 'tools/list', {})
  const tools = (result?.tools ?? []).filter(({ name }) => name === 'skyberga_steps')

  put(join(folder, 'turn.json'), { key: asked.key, ask: asked.ask, prompt: text, tools })
  note({ event: 'start', tools: tools.length })
  const until = Date.now() + TURN_MS

  for (let number = 1; Date.now() < until;) {
    const said = get(join(folder, 'answer.json'))

    if (said) {
      note({ event: 'end', ...said })
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: said.text },
          },
        },
      })

      return { stopReason: 'end_turn' }
    }
    const wanted = get(join(folder, `call-${number}.json`))

    if (!wanted) {
      await sleep(POLL_MS)
      continue
    }
    const began = Date.now()

    note({ event: 'call', number, args: wanted })
    const message = await exchange(sessionId, 'tools/call', {
      name: 'skyberga_steps',
      arguments: { device: asked.device, ...wanted },
    }).catch((error) => ({ error: { message: String(error?.message ?? error) } }))
    const report = reportOf(message)

    note({
      event: 'result',
      number,
      ms: Date.now() - began,
      status: report?.status ?? 'error',
      steps: report?.steps ?? [],
    })
    put(join(folder, `result-${number}.json`), message.result?.content ?? message.error ?? message)
    number++
  }
  note({ event: 'timeout' })

  return { stopReason: 'end_turn' }
}
