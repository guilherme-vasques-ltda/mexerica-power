// Messages whose connection to the agent's computer drops before, during and after the send. Each
// is counted at the end: stored, started, finished and answered exactly once.
//
//   DROP_SENDS  messages sent (200)      DROP_CHATS  conversations writing at once (10)
//   DROP_TURNS  messages per conversation (5)
//   DROP_KINDS  where to cut (see drop-relay.ts), separated by commas (all of them, in turn)
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { agentLog } from './agent-log.ts'
import { DROPS, startDropRelay } from './drop-relay.ts'
import { artifacts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'

import type { Drop } from './drop-relay.ts'

const { MongoClient } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')
const SENDS = Number(process.env.DROP_SENDS ?? 200)
const CHATS = Number(process.env.DROP_CHATS ?? 10)
const TURNS = Number(process.env.DROP_TURNS ?? 5)
const KINDS = (process.env.DROP_KINDS?.split(',') ?? [...DROPS]) as Drop[]
/** How long one person waits for an answer before writing again. */
const WAIT_MS = Number(process.env.DROP_WAIT_MS ?? 90_000)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

type Sent = {
  marker: string
  chat: string
  id: string
  drop: Drop
  accepted: string[]
  waitedMs: number
}

let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  let relay: Awaited<ReturnType<typeof startDropRelay>> | undefined
  const stack = await startStack({
    redis: true,
    computersDial: async (apiUrl) => (relay = await startDropRelay(apiUrl)).url,
  })

  if (!relay) throw new Error('The computers do not go through the relay')
  const { plan, cuts, cutNow } = relay
  const mongo = await new MongoClient(stack.mongoUri).connect()
  const db = mongo.db('nuphos_e2e')
  const messages = db.collection('agent_messages')
  const conversations = db.collection('agent_conversations')
  const headers = { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' }

  writeFileSync(join(artifacts, 'release'), '')

  const post = async ({ chat, id }: Sent, text: string) => {
    const response = await fetch(`${stack.apiUrl}/agent/chat`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(150_000),
      body: JSON.stringify({
        id: chat,
        teamId: stack.teamId,
        streamId: randomUUID(),
        messages: [{ id, role: 'user', parts: [{ type: 'text', text }] }],
      }),
    })
    const code = response.ok
      ? ''
      : `:${/"code":"(\w+)"/.exec(await response.text())?.[1] ?? 'no-code'}`

    void response.body?.cancel().catch(() => {})

    return `${String(response.status)}${code}`
  }
  const answers = async ({ chat, marker }: Sent) =>
    (await messages.find({ sessionId: chat, role: 'assistant' }).toArray())
      .map(
        (row) => JSON.stringify(row.parts).split(new RegExp(`ACK ${marker}(?![0-9])`)).length - 1,
      )
      .reduce((sum, times) => sum + times, 0)

  const sent: Sent[] = []
  let next = 0
  const person = async (index: number) => {
    await sleep(index * 700)
    let chat = randomUUID()

    for (let turn = 0; next < SENDS; turn++) {
      const number = next++
      const drop = KINDS[number % KINDS.length]

      // A new session is only opened by a new conversation.
      if (turn % TURNS === 0 || drop === 'opening') chat = randomUUID()
      const message: Sent = {
        marker: `E2E_DELIVERY:m${String(number)}`,
        chat,
        id: randomUUID(),
        drop,
        accepted: [],
        waitedMs: 0,
      }
      const at = Date.now()
      const text = `Work ${drop === 'working' ? 'E2E_WORK_MS=3000 ' : ''}${message.marker}`

      sent.push(message)
      if (drop === 'sending') setTimeout(() => cutNow(message.marker), Math.random() * 400)
      else plan.set(message.marker, drop)
      // The app sends the same message again until the server takes it.
      for (let attempt = 0; attempt < 60; attempt++) {
        const status = await post(message, text).catch(() => 'network')

        message.accepted.push(status)
        if (status.startsWith('20')) break
        await sleep(1_500)
      }
      await until('the answer', async () => (await answers(message)) > 0, WAIT_MS).catch(() => {})
      message.waitedMs = Date.now() - at
      await sleep(200 + Math.random() * 1_000)
    }
  }

  await Promise.all(Array.from({ length: CHATS }, (_, index) => person(index)))
  // Long enough for a second answer to show.
  await sleep(60_000)

  const log = agentLog(stack)
  const events = (marker: string, event: string) =>
    log.filter((entry) => entry.marker === marker && entry.event === event).length
  const byDrop: Record<
    string,
    {
      sent: number
      cut: number
      once: number
      told: number
      untold: number
      repeated: number
      worstWaitMs: number
    }
  > = {}
  const total = { once: 0, told: 0, untold: 0, repeated: 0 }
  const details: string[] = []

  for (const message of sent) {
    const { marker, chat, id, drop, waitedMs } = message
    const facts = {
      stored: await messages.countDocuments({ sessionId: chat, role: 'user', messageId: id }),
      started: events(marker, 'start'),
      finished: events(marker, 'finish'),
      answered: await answers(message),
    }
    const wrong = Object.values(facts).some((n) => n !== 1)
    const row = (byDrop[drop] ??= {
      sent: 0,
      cut: 0,
      once: 0,
      told: 0,
      untold: 0,
      repeated: 0,
      worstWaitMs: 0,
    })

    row.sent++
    if (cuts.some((one) => one.marker === marker)) row.cut++
    row.worstWaitMs = Math.max(row.worstWaitMs, waitedMs)
    const rows = await messages.find({ sessionId: chat }).sort({ createdAt: 1 }).toArray()
    // What the conversation shows between this message and the person's next one.
    const from = rows.findIndex((one) => one.messageId === id)
    const next = rows.findIndex(
      (one, at) => at > from && one.messageId !== id && one.metadata?.sender?.type === 'user',
    )
    const told =
      /turn-interrupted|connection to the computer dropped|This message was not sent/.test(
        JSON.stringify(rows.slice(from, next < 0 ? undefined : next)),
      )
    const end = !wrong
      ? 'once'
      : Object.values(facts).some((n) => n > 1)
        ? 'repeated'
        : told
          ? 'told'
          : 'untold'

    row[end]++
    total[end]++
    if (!wrong) continue
    details.push(
      `${end} ${marker} ${drop} ${chat} ${JSON.stringify({ ...facts, waitedMs, posts: message.accepted })}`,
    )
    writeFileSync(
      join(artifacts, `wrong-${marker.split(':')[1]}.json`),
      JSON.stringify(
        {
          cuts,
          log: log.filter((entry) => entry.marker === marker),
          conversation: await conversations.findOne({ sessionId: chat }),
          rows,
        },
        null,
        2,
      ),
    )
  }
  for (const line of details) console.log(`WRONG ${line}`)
  console.table(byDrop)
  console.log(`RESULT ${JSON.stringify({ sent: sent.length, cuts: cuts.length, ...total })}`)
  failed = details.length > 0 || cuts.length < sent.length
  await mongo.close()
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
