// Swapping the server's version with people using it (MEP-2656). Apps, messages, long turns,
// approvals and routines keep running through the local proxy while servers are swapped again and
// again, with crashes in between. Then every message is counted: stored, run and answered once.
//
//   SWAP_OTHER    the apps/backend of another version; swaps alternate between it and this one
//   SWAP_STREAMS  app change streams kept open (100)   SWAP_CHATS  conversations writing (20)
//   SWAP_APPROVE_EVERY  one conversation in this many asks for approvals (5)
//   SWAP_PLAN     swap | kill-new | kill-old | kill-proxy, separated by commas
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { agentLog } from './agent-log.ts'
import { artifacts, signalGroup, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'

const { MongoClient } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')
const HERE = resolve(import.meta.dirname, '../../apps/backend')
const OTHER = process.env.SWAP_OTHER ?? HERE
const STREAMS = Number(process.env.SWAP_STREAMS ?? 100)
const CHATS = Number(process.env.SWAP_CHATS ?? 20)
/** One conversation in this many asks for an approval in every turn. */
const APPROVE_EVERY = Number(process.env.SWAP_APPROVE_EVERY ?? 5)
const PLAN = (process.env.SWAP_PLAN ?? 'swap,swap,kill-new,swap,kill-old,kill-proxy,swap').split(
  ',',
)
/** Long enough that some turns outlive the drain and are handed to the next server. */
const WORK_MS = [0, 0, 3_000, 12_000, 25_000, 70_000]
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const pick = <T>(all: T[]) => all[Math.floor(Math.random() * all.length)]
const count = (into: Record<string, number>, key: string) => {
  into[key] = (into[key] ?? 0) + 1
}

type Sent = { marker: string; chat: string; id: string; approval: boolean; seenMs: number }

let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack({ redis: true, proxy: true })
  const headers = { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' }
  const mongo = await new MongoClient(stack.mongoUri).connect()
  const db = mongo.db('nuphos_e2e')
  const conversations = db.collection('agent_conversations')
  const messages = db.collection('agent_messages')

  // Turns wait here only when a scenario asks; none does.
  writeFileSync(join(artifacts, 'release'), '')
  let stopped = false
  const sent: Sent[] = []
  const firstAnswers: Record<string, number> = {}
  const clicks: Record<string, number> = {}
  const gaps: number[] = []
  let open = 0

  // An app's change stream, which reconnects as the Desktop does.
  const app = async () => {
    let lostAt = 0

    while (!stopped) {
      try {
        const response = await fetch(`${stack.apiUrl}/teams/${stack.teamId}/agent-changes`, {
          headers,
        })

        if (!response.ok || !response.body) throw new Error(String(response.status))
        if (lostAt) gaps.push(Date.now() - lostAt)
        open++
        const reader = response.body.getReader()

        try {
          while (!stopped && !(await reader.read()).done);
        } finally {
          open--
          void reader.cancel().catch(() => {})
        }
      } catch {
        /* reconnects below */
      }
      lostAt = Date.now()
      await sleep(500 + Math.random() * 1_000)
    }
  }

  const post = async (chat: string, id: string, text: string) => {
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

    // The turn goes on without this reader, as when an app goes to the background.
    void response.body?.cancel().catch(() => {})

    return `${String(response.status)}${code}`
  }
  const answered = async (chat: string, marker: string) =>
    (await messages.find({ sessionId: chat, role: 'assistant' }).toArray()).filter((row) =>
      new RegExp(`ACK ${marker}(?![0-9])`).test(JSON.stringify(row.parts)),
    ).length

  const approve = async (chat: string, marker: string) => {
    const card = async () =>
      (
        ((await conversations.findOne({ sessionId: chat }))?.approvalCards ?? []) as {
          waitId: string
          toolCallId: string
          status: string
        }[]
      ).findLast(({ status }) => status === 'waiting')

    await until('the approval card', card, 90_000)
    await sleep(Math.random() * 20_000)
    const resolutionId = randomUUID()

    for (let attempt = 0; attempt < 60; attempt++) {
      if (agentLog(stack).some((e) => e.event === 'permission-allow' && e.marker === marker)) return
      const now = await card()

      if (now) {
        const path = `/agent/conversations/${chat}/tool-approvals/${encodeURIComponent(now.toolCallId)}`
        const status = await fetch(`${stack.apiUrl}${path}?teamId=${stack.teamId}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ decision: 'allow', waitId: now.waitId, resolutionId }),
        }).then(
          (response) => String(response.status),
          () => 'network',
        )

        count(clicks, `${attempt ? 'again' : 'first'}:${status}`)
      }
      await sleep(2_000)
    }
  }

  // One person in one conversation: writes, waits for the answer, writes again.
  const person = async (index: number) => {
    const chat = randomUUID()

    for (let turn = 0; !stopped; turn++) {
      const marker = `E2E_DELIVERY:p${String(index)}-t${String(turn)}`
      const approval = index % APPROVE_EVERY === 0
      const id = randomUUID()
      const work = pick(WORK_MS)
      const text = `Work ${approval ? 'E2E_PERMISSION_TITLED' : ''} E2E_WORK_MS=${String(work)} ${marker}`
      const message: Sent = { marker, chat, id, approval, seenMs: 0 }
      const at = Date.now()

      sent.push(message)
      // The app sends the same message again until a server takes it.
      for (let attempt = 0; attempt < 100; attempt++) {
        const status = await post(chat, id, text).catch(() => 'network')

        if (!attempt) count(firstAnswers, status)
        if (status.startsWith('20')) break
        await sleep(1_500)
      }
      const clicked = approval ? approve(chat, marker).catch(() => {}) : undefined

      await until('the answer', async () => answered(chat, marker), 180_000).catch(() => {})
      await clicked
      message.seenMs = Date.now() - at - work
      await sleep(500 + Math.random() * 2_000)
    }
  }

  // Routines due every minute: each minute runs once, whichever server is up.
  const routines: { id: string; marker: string; madeAt: number }[] = []

  for (let index = 0; index < 3; index++) {
    const chat = randomUUID()
    const opening = `E2E_DELIVERY:r${String(index)}-open`

    await post(chat, randomUUID(), `Hi ${opening}`)
    await until('the routine conversation to open', async () => answered(chat, opening))
    const marker = `E2E_DELIVERY:r${String(index)}-tick`
    const response = await fetch(`${stack.apiUrl}/agent/triggers`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        teamId: stack.teamId,
        targetSessionId: chat,
        name: `Live swap ${String(index)}`,
        triggerType: 'cron',
        cronExpression: '* * * * *',
        messageTemplate: `Tick ${marker}`,
      }),
    })

    if (!response.ok)
      throw new Error(`Routine: ${String(response.status)} ${await response.text()}`)
    routines.push({ ...((await response.json()) as { id: string }), marker, madeAt: Date.now() })
  }

  for (let index = 0; index < STREAMS; index++) {
    void app()
    if (index % 50 === 49) await sleep(50)
  }
  await until('every app to connect', async () => open >= STREAMS)
  const people = Array.from({ length: CHATS }, (_, index) => person(index))

  await sleep(10_000)
  // The first server is the stack's own; its process group ends with the swap.
  let current = stack.firstBackend
  let version = process.env.E2E_FIRST_BACKEND ?? HERE
  let proxyDowns = 0
  const ready = (url: string) =>
    until(
      'the next server to be ready',
      async () => (await fetch(`${url}/health/ready`)).ok,
      120_000,
    )

  for (const step of PLAN) {
    const next = version === HERE ? OTHER : HERE
    const at = Date.now()

    if (step === 'kill-proxy') {
      proxyDowns++
      await stack.restartProxy(500)
    } else if (step === 'kill-old') {
      // The server in use dies without a word; the next one is started after it.
      signalGroup(current, 'SIGKILL')
      const server = stack.startBehindProxy(next)

      await ready(server.url)
      current = server.child
      version = next
    } else {
      const server = stack.startBehindProxy(next)

      if (step === 'kill-new') {
        // The new server dies as it takes its first requests; the old one goes on.
        await ready(server.url)
        await sleep(3_000)
        signalGroup(server.child, 'SIGKILL')
      } else {
        await ready(server.url)
        await sleep(2_500)
        const old = current
        const exited = new Promise<void>((done) => old.once('exit', () => done()))

        signalGroup(old, 'SIGTERM')
        current = server.child
        version = next
        await exited
      }
    }
    console.log(
      `STEP ${step} ${String(Math.round((Date.now() - at) / 1000))}s open=${String(open)}`,
    )
    await sleep(15_000)
  }
  stopped = true
  await Promise.all(people)
  await sleep(10_000)

  const log = agentLog(stack)
  const events = (marker: string, event: string) =>
    log.filter((entry) => entry.marker === marker && entry.event === event).length
  const wrong: string[] = []

  for (const { marker, chat, id, approval } of sent) {
    const stored = await messages.countDocuments({ sessionId: chat, role: 'user', messageId: id })
    const facts = {
      stored,
      started: events(marker, 'start'),
      finished: events(marker, 'finish'),
      answered: await answered(chat, marker),
      ...(approval ? { allowed: events(marker, 'permission-allow') } : {}),
    }

    if (Object.values(facts).some((n) => n !== 1))
      wrong.push(`${marker} ${chat} ${JSON.stringify(facts)}`)
  }
  const now = Date.now()
  const runs = await Promise.all(
    routines.map(async ({ marker, madeAt }) => ({
      marker,
      due: Math.floor(now / 60_000) - Math.floor(madeAt / 60_000),
      started: events(marker, 'start'),
      finished: events(marker, 'finish'),
    })),
  )
  const sorted = (values: number[]) => values.toSorted((a, b) => a - b)
  const at = (values: number[], share: number) =>
    sorted(values)[Math.min(values.length - 1, Math.floor(values.length * share))] ?? 0
  const seen = sent.map(({ seenMs }) => seenMs)

  for (const line of wrong) console.log(`WRONG ${line}`)
  console.log(
    `RESULT ${JSON.stringify({
      plan: PLAN.join(','),
      streams: STREAMS,
      chats: CHATS,
      messages: sent.length,
      wrong: wrong.length,
      approvals: sent.filter(({ approval }) => approval).length,
      clicks,
      firstAnswers,
      routines: runs,
      streamGapMs: { times: gaps.length, half: at(gaps, 0.5), worst1pct: at(gaps, 0.99) },
      answerWaitMs: { half: at(seen, 0.5), worst1pct: at(seen, 0.99) },
      proxyDowns,
    })}`,
  )
  failed = wrong.length > 0 || runs.some((r) => r.started > r.due + 1 || r.started !== r.finished)
  if (existsSync(join(artifacts, 'proxy.log')))
    console.log(
      `Proxy errors: ${String(readFileSync(join(artifacts, 'proxy.log'), 'utf8').split('"level":"error"').length - 1)}`,
    )
  await mongo.close()
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
