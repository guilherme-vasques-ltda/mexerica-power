// One person at one installed app while the server is swapped behind the local proxy (MEP-2656).
import { resolve } from 'node:path'

import { agentLog } from './agent-log.ts'
import { fixtureRuntimeId } from './backend-log.ts'
import { client } from './binding-access-scenarios.ts'
import { until } from './processes.ts'
import { linger, nextServer, retire, sleep } from './swap-steps.ts'

import type { startStack } from './stack.ts'

const { MongoClient } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')

export type SwapStack = Awaited<ReturnType<typeof startStack>>
export const BOT = 'Swap Agent'
const SWAPS = Number(process.env.SWAPS ?? 3)
const TICK = 'E2E_DELIVERY:routine-tick'
const WORK_MS = [0, 3_000, 12_000, 25_000]
/** One message in this many asks for an approval. */
const APPROVE_EVERY = Number(process.env.E2E_APPROVE_EVERY ?? 3)

/** What a person does in this app. */
export type Hands = {
  /** Types and sends; returns how many extra times it had to be sent. */
  send: (text: string, marker: string) => Promise<number>
  /** Presses "Approve once" on the open card, if there is one. */
  approve: () => Promise<boolean>
  /** How many times the text is on screen now. */
  count: (text: string) => Promise<number>
  shot: (name: string) => Promise<unknown>
}

const newBot = async (stack: SwapStack, title: string, runtimeId?: string) => {
  const api = client(stack.apiUrl, stack.token)
  const made = await api('POST', '/agent/bots', {
    teamId: stack.teamId,
    title,
    avatar: '07-ada',
    agentRuntime: 'claude-code',
    runtimeId: runtimeId ?? (await fixtureRuntimeId(stack)),
  })
  const { sessionId } = made.body as { sessionId: string }

  await api('PUT', '/agent/auto-mode/bypass', { sessionId, bypass: false })

  return sessionId
}

export const prepareBot = (stack: SwapStack, runtimeId?: string) => newBot(stack, BOT, runtimeId)

/** Every minute, on an Agent of its own, whichever server is up. */
async function startRoutine(stack: SwapStack) {
  const targetSessionId = await newBot(stack, 'Swap Routine')
  const made = await client(stack.apiUrl, stack.token)('POST', '/agent/triggers', {
    teamId: stack.teamId,
    targetSessionId,
    name: 'Live swap',
    triggerType: 'cron',
    cronExpression: '* * * * *',
    messageTemplate: `Tick ${TICK}`,
  })

  if (made.status >= 300) throw new Error(`Routine: ${String(made.status)} ${made.text}`)
}

export async function runSwaps(stack: SwapStack, sessionId: string, hands: Hands) {
  const count = (marker: string, event: string) =>
    agentLog(stack).filter((e) => e.marker === marker && e.event === event).length
  const seen: Record<string, unknown>[] = []
  const run = { stopped: false }
  const person = async () => {
    let turn = 0

    while (!run.stopped) {
      const marker = `E2E_DELIVERY:app-t${String(turn)}x`
      const work = WORK_MS[turn % WORK_MS.length]
      const approval = turn % APPROVE_EVERY === 1 % APPROVE_EVERY
      const at = Date.now()
      const resent = await hands.send(
        `Work ${approval ? 'E2E_PERMISSION_TITLED ' : ''}E2E_WORK_MS=${String(work)} ${marker}`,
        marker,
      )
      let clicks = 0

      if (approval) {
        const end = Date.now() + 120_000
        const late = setTimeout(() => void hands.shot(`no-card-${String(turn)}`), 15_000)

        while (Date.now() < end && count(marker, 'permission-allow') === 0) {
          if (await hands.approve()) {
            clicks++
            await sleep(3_000)
          } else await sleep(500)
        }
        clearTimeout(late)
      }
      const end = Date.now() + 150_000
      let shown = 0

      while (Date.now() < end && !shown) {
        shown = await hands.count(`POSTED ${marker}`)
        if (!shown) await sleep(500)
      }
      if (!shown) await hands.shot(`unread-${String(turn)}`)
      seen.push({ marker, approval, resent, clicks, shown, waitMs: Date.now() - at })
      turn++
      await sleep(300)
      await linger(1_500)
    }
  }

  await startRoutine(stack)
  const ticks: number[] = [Date.now()]
  // Each routine keeps a second of the minute of its own, so its runs come one minute apart.
  const clock = setInterval(() => {
    while (ticks.length <= count(TICK, 'start')) ticks.push(Date.now())
  }, 500)
  const talking = person()
  let current = stack.firstBackend

  await sleep(Number(process.env.E2E_CALM_MS ?? 12_000))
  for (let swap = 1; swap <= SWAPS; swap++) {
    const at = Date.now()
    const next = await nextServer(stack)

    await sleep(2_500)
    const exited = retire(current)

    current = next
    await sleep(1_000)
    await hands.shot(`during-swap-${String(swap)}`)
    await exited
    console.log(`STEP swap ${String(swap)} ${String(Math.round((Date.now() - at) / 1000))}s`)
    await sleep(15_000)
  }
  run.stopped = true
  await talking
  // The Agent posts before its turn ends, so the last one may still be working.
  await until(
    'the last turn',
    async () => count(seen.at(-1)!.marker as string, 'finish') > 0,
    60_000,
  ).catch(() => undefined)
  clearInterval(clock)
  ticks.push(Date.now())
  const gaps = ticks.slice(1).map((at, i) => Math.round((at - ticks[i]!) / 1000))
  // The first and the last gap are parts of a minute.
  const steady =
    gaps.length > 2 &&
    gaps.every((gap, i) => gap < 80 && (i === 0 || i === gaps.length - 1 || gap > 40)) &&
    count(TICK, 'start') - count(TICK, 'finish') <= 1
  const mongo = await new MongoClient(stack.mongoUri).connect()
  const stored = await mongo
    .db('nuphos_e2e')
    .collection('agent_messages')
    .find({ sessionId })
    .toArray()
  let ok = steady

  await mongo.close()
  for (const one of seen) {
    const marker = one.marker as string
    const said = (role: string, text: string) =>
      stored.filter((r) => r.role === role && JSON.stringify(r.parts).includes(text)).length
    const once = {
      shown: one.shown as number,
      stored: said('user', marker),
      started: count(marker, 'start'),
      finished: count(marker, 'finish'),
      answered: said('assistant', `ACK ${marker}`),
      ...(one.approval
        ? { allowed: count(marker, 'permission-allow'), clicks: one.clicks as number }
        : {}),
    }
    const good = Object.values(once).every((n) => n === 1)

    if (!good) {
      ok = false
      for (const row of stored.filter((r) => JSON.stringify(r.parts).includes(marker)))
        console.log(
          `ROW ${JSON.stringify({ id: row.messageId, index: row.index, role: row.role, at: row.createdAt, source: row.metadata?.source, text: JSON.stringify(row.parts).slice(0, 400) })}`,
        )
    }
    console.log(`${good ? 'ok   ' : 'WRONG'} ${JSON.stringify({ ...one, ...once })}`)
  }
  console.log(`${steady ? 'ok   ' : 'WRONG'} routine gaps in seconds: ${gaps.join(' ')}`)
  console.log(`RESULT messages=${String(seen.length)} swaps=${String(SWAPS)}`)

  return ok
}
