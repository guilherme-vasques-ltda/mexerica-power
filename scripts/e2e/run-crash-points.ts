// The server dies at four exact points, TIMES each: after an answer is heard and before it is stored,
// after a post is stored and before its Agent is told, as an accepted webhook starts, and twice while the same queued event runs (MEP-2656). Each
// is then counted: stored, run and answered once. OWED=false runs the server without the fix.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { agentLog } from './agent-log.ts'
import { fixtureRuntimeId } from './backend-log.ts'
import { client } from './binding-access-scenarios.ts'
import { artifacts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'
import { nextServer, sleep } from './swap-steps.ts'

const { MongoClient } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')
const { Queue } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/bullmq')
)) as typeof import('../../apps/backend/node_modules/bullmq')
const TIMES = Number(process.env.TIMES ?? 10)
/** 0 leaves that part out. */
const ANSWERS = Number(process.env.ANSWERS ?? TIMES)
const POSTS = Number(process.env.POSTS ?? TIMES)
const HOOKS = Number(process.env.HOOKS ?? TIMES)
const EVENTS = Number(process.env.EVENTS ?? TIMES)
const WAIT_MS = Number(process.env.WAIT_MS ?? 150_000)
const FILE = join(artifacts, 'crash.json')
const LOG = join(artifacts, 'crash.jsonl')
const arm = (point: string, text: string, left: number) =>
  writeFileSync(FILE, JSON.stringify({ point, text, left }))
const deaths = () =>
  existsSync(LOG)
    ? readFileSync(LOG, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { point: string; triggerId?: string; fireId?: string })
    : []
let failed: boolean

try {
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack({
    redis: true,
    proxy: true,
    backendStub: {
      preload: resolve(import.meta.dirname, 'crash-point.ts'),
      env: {
        E2E_CRASH_FILE: FILE,
        E2E_CRASH_LOG: LOG,
        MEXERICA_OWED_WAKES_ENABLED: process.env.OWED ?? 'true',
      },
    },
  })
  const api = client(stack.apiUrl, stack.token)
  const mongo = await new MongoClient(stack.mongoUri).connect()
  const messages = mongo.db('nuphos_e2e').collection('agent_messages')
  const events = (marker: string, event: string) =>
    agentLog(stack).filter((e) => e.marker === marker && e.event === event).length
  const must = async (method: string, path: string, body: object) => {
    const made = await api(method, path, { teamId: stack.teamId, ...body })

    if (made.status >= 300) throw new Error(`${path}: ${String(made.status)} ${made.text}`)

    return made.body as { sessionId: string; id: string }
  }
  const newBot = async (title: string) =>
    (
      await must('POST', '/agent/bots', {
        title,
        avatar: '07-ada',
        agentRuntime: 'claude-code',
        runtimeId: await fixtureRuntimeId(stack),
      })
    ).sessionId
  const run = { stopped: false }
  let current = stack.firstBackend

  // Whatever keeps the server up starts it again as soon as it is gone.
  const keeper = (async () => {
    while (!run.stopped) {
      if (current.exitCode !== null || current.signalCode !== null) {
        await sleep(1_000)
        current = await nextServer(stack)
      }
      await sleep(250)
    }
  })()
  let wrong = 0
  const told = (name: string, facts: Record<string, number>, note: object) => {
    const good = Object.values(facts).every((n) => n === 1)

    if (!good) wrong++
    console.log(`${good ? 'ok   ' : 'WRONG'} ${name} ${JSON.stringify({ ...facts, ...note })}`)
  }
  const replies = async (chat: string, marker: string) =>
    (await messages.find({ sessionId: chat, role: 'assistant' }).toArray())
      .map((row) => JSON.stringify(row.parts).split(`ACK ${marker}`).length - 1)
      .reduce((sum, n) => sum + n, 0)
  // An Agent never written to before: no older recovery knows it.
  const newChat = async (index: number) => {
    const bot = await newBot(`Crash Agent ${String(index)}`)
    const { sessionId } = await must('POST', '/agent/channels', {})

    await must('POST', `/agent/conversations/${sessionId}/agents`, { sessionId: bot })

    return sessionId
  }
  const post = (chat: string, id: string, text: string) =>
    api('POST', `/agent/conversations/${chat}/channel-messages`, {
      teamId: stack.teamId,
      id,
      text,
    }).then(
      ({ status }) => status,
      () => 0,
    )
  const answers: { chat: string; marker: string; waitedMs: number }[] = []

  for (let index = 0; index < ANSWERS; index++) {
    const chat = randomUUID()
    const marker = `E2E_DELIVERY:heard-${String(index)}x`
    const before = deaths().length
    const ask = (text: string) =>
      must('POST', '/agent/chat', {
        id: chat,
        streamId: randomUUID(),
        messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
      }).catch(() => undefined)

    arm('heard', `ACK ${marker}`, 1)
    void ask(`Work E2E_WORK_MS=3000 ${marker}`)
    await until('the server to die', async () => deaths().length > before, 60_000)
    const at = Date.now()

    await until('the answer', () => replies(chat, marker), WAIT_MS).catch(() => {})
    answers.push({ chat, marker, waitedMs: Date.now() - at })
  }
  if (ANSWERS) await sleep(30_000)
  for (const { chat, marker, waitedMs } of answers)
    told(
      marker,
      {
        started: events(marker, 'start'),
        finished: events(marker, 'finish'),
        answered: await replies(chat, marker),
      },
      { waitedMs },
    )
  const posts: { chat: string; marker: string; id: string; note: object }[] = []

  for (let index = 0; index < POSTS; index++) {
    const marker = `E2E_DELIVERY:stored-${String(index)}x`
    const id = randomUUID()
    const before = deaths().length
    const chat = await newChat(index)

    arm('stored', marker, 1)
    const first = await post(chat, id, `Work ${marker}`)

    await until('the server to die', async () => deaths().length > before)
    const at = Date.now()
    let again: number | undefined

    // Half the apps send it again, as they do when the answer was lost; half are closed by then.
    if (index % 2)
      for (again = 0; !String(again).startsWith('20'); await sleep(1_000))
        again = await post(chat, id, `Work ${marker}`)
    await until('the answer', async () => events(marker, 'finish') > 0, WAIT_MS).catch(() => {})
    posts.push({ chat, marker, id, note: { first, again, waitedMs: Date.now() - at } })
  }
  // Late repeats would show by now.
  if (POSTS) await sleep(60_000)
  for (const { chat, marker, id, note } of posts)
    told(
      marker,
      {
        stored: await messages.countDocuments({ sessionId: chat, messageId: id }),
        started: events(marker, 'start'),
        finished: events(marker, 'finish'),
        answered: (await messages.find({ sessionId: chat }).toArray()).filter((row) =>
          JSON.stringify(row.parts).includes(`POSTED ${marker}`),
        ).length,
      },
      note,
    )

  // A webhook its sender does not send again: many never do.
  const hooked = await newBot('Crash Webhooks')
  const hook = (await must('POST', '/agent/triggers', {
    targetSessionId: hooked,
    name: 'Crash webhook',
    triggerType: 'webhook',
    messageTemplate: 'Order {{payload}}',
  })) as unknown as { id: string; webhookSecret: string }
  const hooks: { marker: string; note: object }[] = []

  for (let index = 0; index < HOOKS; index++) {
    const marker = `E2E_DELIVERY:hook-${String(index)}x`
    const before = deaths().length

    arm('webhook', marker, 1)
    const answer = await fetch(`${stack.apiUrl}/webhooks/${hook.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-secret': hook.webhookSecret },
      body: JSON.stringify({ order: marker }),
    }).then(
      ({ status }) => status,
      () => 0,
    )

    await until('the server to die', async () => deaths().length > before)
    const at = Date.now()

    await until('the webhook to run', async () => events(marker, 'finish') > 0, WAIT_MS).catch(
      () => {},
    )
    hooks.push({ marker, note: { answer, waitedMs: Date.now() - at } })
  }
  if (HOOKS) await sleep(60_000)
  for (const { marker, note } of hooks)
    told(
      marker,
      {
        stored: await messages.countDocuments({
          sessionId: hooked,
          role: 'user',
          'parts.text': { $regex: `${marker}(?![0-9])` },
        }),
        started: events(marker, 'start'),
        finished: events(marker, 'finish'),
      },
      note,
    )

  const agent = await newBot('Crash Events')
  const [host, port] = stack.backendEnv.ATLAS_REDIS_SENTINELS!.split(':')
  const queue = new Queue('atlas-agent-triggers', {
    connection: { sentinels: [{ host, port: Number(port) }], name: 'mymaster' },
  })
  const queued: { marker: string; messageId: string; waitedMs: number }[] = []

  for (let index = 0; index < EVENTS; index++) {
    const marker = `E2E_DELIVERY:event-${String(index)}x`
    const messageId = randomUUID()
    const before = deaths().length

    arm('event', marker, 2)
    // As enqueueResourceTurn writes it.
    await queue.add(
      'resource-session-turn',
      {
        sessionId: agent,
        resourceId: 'r1',
        messageId,
        summary: `Event ${marker}`,
        producer: 'resource_webhook',
      },
      {
        jobId: messageId,
        attempts: 6,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnFail: false,
      },
    )
    await until('two deaths', async () => deaths().length >= before + 2, 300_000)
    const at = Date.now()

    await until('the event to run', async () => events(marker, 'finish') > 0, WAIT_MS).catch(
      () => {},
    )
    queued.push({ marker, messageId, waitedMs: Date.now() - at })
  }
  await sleep(60_000)
  for (const { marker, messageId, waitedMs } of queued) {
    const job = await queue.getJob(messageId)

    told(
      marker,
      {
        stored: await messages.countDocuments({ sessionId: agent, messageId }),
        started: events(marker, 'start'),
        finished: events(marker, 'finish'),
      },
      { waitedMs, job: await job?.getState(), reason: job?.failedReason },
    )
  }
  await queue.close()
  console.log(
    `RESULT ${JSON.stringify({ times: TIMES, owed: process.env.OWED ?? 'true', deaths: deaths().length, wrong })}`,
  )
  failed = wrong > 0
  run.stopped = true
  await keeper
  await mongo.close()
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
