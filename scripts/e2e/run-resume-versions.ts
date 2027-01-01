// An answer begun on one server version is read, half way, from the other (MEP-2656): both ways,
// from the start and from the middle, and never into another conversation. SWAP_OTHER is the
// apps/backend of the other version.
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { artifacts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'
import { sleep } from './swap-steps.ts'

const HERE = resolve(import.meta.dirname, '../../apps/backend')
const OTHER = process.env.SWAP_OTHER!
const TIMES = Number(process.env.TIMES ?? 5)
let failed = false

try {
  const stack = await startStack({ redis: true, proxy: true })

  writeFileSync(join(artifacts, 'release'), '')
  const headers = { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' }
  const first = process.env.E2E_FIRST_BACKEND ?? HERE
  // Both versions stay up, each asked at its own address.
  const second = stack.startBehindProxy(first === HERE ? OTHER : HERE)
  const firstUrl = `http://127.0.0.1:${String(await portOf(stack.firstBackend.pid!))}`

  await until(
    'the second server',
    async () => (await fetch(`${second.url}/health/ready`)).ok,
    120_000,
  )
  const [here, other] = first === HERE ? [firstUrl, second.url] : [second.url, firstUrl]
  const ask = (url: string, chat: string, streamId: string, body: object) =>
    fetch(`${url}/agent/chat`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ id: chat, teamId: stack.teamId, streamId, ...body }),
    })
  const frames = (text: string) =>
    text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())

  for (const [name, from, to] of [
    ['new to old', here, other],
    ['old to new', other, here],
  ] as const)
    for (let index = 0; index < TIMES; index++) {
      const chat = randomUUID()
      const streamId = randomUUID()
      const marker = `E2E_DELIVERY:${name.replaceAll(' ', '-')}-${String(index)}x`
      const messages = [
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: `Work E2E_WORK_MS=5000 ${marker}` }],
        },
      ]
      const whole = ask(from, chat, streamId, { messages }).then((response) => response.text())

      await sleep(2_500)
      const [again, middle, stranger] = await Promise.all([
        ask(to, chat, streamId, { messages, resume: true, resumeFrom: 0 }).then(async (r) => ({
          status: r.status,
          text: await r.text(),
        })),
        ask(to, chat, streamId, { messages, resume: true, resumeFrom: 3 }).then(async (r) => ({
          status: r.status,
          text: await r.text(),
        })),
        ask(to, randomUUID(), streamId, { messages, resume: true, resumeFrom: 0 }).then(
          async (r) => ({ status: r.status, text: await r.text() }),
        ),
      ])
      const original = frames(await whole)
      const facts = {
        statuses: [again.status, middle.status, stranger.status],
        original: original.length,
        again: frames(again.text).length,
        middle: frames(middle.text).length,
        answered: again.text.includes(`ACK ${marker}`) && middle.text.includes(`ACK ${marker}`),
        leaked: stranger.text.includes(marker),
      }
      const good = facts.answered && !facts.leaked

      if (!good) failed = true
      console.log(good ? 'ok   ' : 'WRONG', name, JSON.stringify(facts))
      if (!good) console.log(again.text.slice(0, 300))
      await sleep(500)
    }
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)

/** The port a server of the stack listens on. */
async function portOf(pid: number) {
  const { readFileSync } = await import('node:fs')

  return /(?:^|\0)PORT=(\d+)/.exec(readFileSync(`/proc/${String(pid)}/environ`, 'utf8'))![1]
}
