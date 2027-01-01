// The iPhone app while the server is swapped behind the local proxy (MEP-2656). The Simulator is on a
// Mac elsewhere: LiveSwapUITests asks this bench what to do next and does it, as a person's hands
// would. Prints the two ports that Mac must reach and the word its requests carry.
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { client } from './binding-access-scenarios.ts'
import { BOT, prepareBot, runSwaps } from './live-swap-app.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'
import { sleep } from './swap-steps.ts'

type Order = { do: string; text?: string }
type Waiting = { order: Order; done: (answer: string) => void }

const word = randomUUID()
const orders: Waiting[] = []
let handed: Waiting | undefined
let arrived = false
let codeGiven = false
let failed: boolean

/** What the hands answer: a count, a draft or "yes". */
const ask = (order: Order) =>
  new Promise<string>((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`No hands for ${order.do}`)), 240_000)

    orders.push({
      order,
      done: (answer) => {
        clearTimeout(timer)
        done(answer)
      },
    })
  })

try {
  const stack = await startStack({ redis: true, proxy: true })
  const api = client(stack.apiUrl, stack.token)
  const { version } = (await api('GET', '/auth/legal-consent')).body as { version: string }
  const accepted = { version, accepted: true }

  await api('PUT', '/auth/legal-consent', { terms: accepted, privacy: accepted })
  await api('PUT', '/auth/ai-consent', { version: '2026-11-23', accepted: true })
  const sessionId = await prepareBot(stack)
  const [port] = await freePorts(1)

  Bun.serve({
    hostname: '127.0.0.1',
    port,
    idleTimeout: 60,
    async fetch(request) {
      const [, given, what, name] = new URL(request.url).pathname.split('/')

      if (given !== word) return new Response(null, { status: 404 })
      if (what === 'shot') {
        writeFileSync(
          join(artifacts, `${String(name).replace(/[^\w-]/g, '')}.png`),
          new Uint8Array(await request.arrayBuffer()),
        )

        return new Response('ok')
      }
      if (what === 'hello') return Response.json({ email: stack.email, bot: BOT })
      if (what === 'code') {
        // Once: nobody else who finds this address signs in with it.
        if (codeGiven) return new Response(null, { status: 410 })
        codeGiven = true

        return new Response(stack.signInCode(stack.email) ?? '')
      }
      const answer = await request.text()

      arrived = true
      if (answer) handed?.done(answer)
      handed = undefined
      for (const end = Date.now() + 20_000; Date.now() < end && !orders.length;) await sleep(50)
      handed = orders.shift()

      return Response.json(handed?.order ?? { do: 'wait' })
    },
  })
  console.log(`READY api=${new URL(stack.apiUrl).port} hands=${String(port)} word=${word}`)
  await until('the iPhone', async () => arrived, 40 * 60_000)
  failed = !(await runSwaps(stack, sessionId, {
    shot: (name) => ask({ do: 'shot', text: name }),
    count: async (text) => Number(await ask({ do: 'count', text })),
    approve: async () => (await ask({ do: 'approve' })) === 'yes',
    send: async (text, marker) => {
      await ask({ do: 'type', text })
      for (let resent = 0; resent < 20; resent++) {
        await ask({ do: 'send' })
        await sleep(1_500)
        if (!(await ask({ do: 'draft' })).includes(marker)) return resent
        await ask({ do: 'shot', text: `refused-${marker.slice(-3)}` })
      }
      throw new Error(`${marker} never left the field`)
    },
  }))
  await ask({ do: 'bye' })
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
