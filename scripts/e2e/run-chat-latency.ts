// `bun run e2e:chat-latency`: how long a message takes from Enter to the agent on a connected
// computer, to the provider, and back to the screen, one time per stage. The agent and the provider
// are stand-ins with a known wait and pace: the numbers say nothing about any real provider.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { startProvider } from './chat-latency-provider.ts'
import { EVERY, PIECES, TOOLS, WAIT, writeReport } from './chat-latency-report.ts'
import { idleFrames, watchTurn } from './chat-latency-window.ts'
import { startDesktop } from './desktop.ts'
import { startLatencyProxy } from './latency-proxy.ts'
import { sessionFor, storeHistory } from './long-transcript-scenarios.ts'
import { artifacts, stopAll, until } from './processes.ts'
import {
  agentOnline,
  fixtureBundle,
  signedInAgent,
  startSecondComputer,
} from './second-computer.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { startStack } from './stack.ts'
import { newTask, openRow, pickAgent, send } from './ui.ts'

import type { Round, Wire } from './chat-latency-report.ts'
import type { Desktop } from './desktop.ts'
import type { Stack } from './stack.ts'

const ROUNDS = Number(process.env.CHAT_LATENCY_ROUNDS ?? 30)
/** The round trip, in ms, put between the server and both the app and the computer. */
const RTT = Number(process.env.CHAT_LATENCY_RTT ?? 0)
const CASES = new Set((process.env.CHAT_LATENCY_CASES ?? 'cold,warm,tools,bot,long').split(','))
/** Runs the app `vite build` left, as people have it, instead of the dev server's. */
const BUILT = process.env.CHAT_LATENCY_BUILT === '1'
const COMPUTER = 'E2E measured computer'
const BOT = 'Measured Bot'
const LONG_WORDS = ' uma mensagem de tamanho comum numa conversa de trabalho'.repeat(8)
const now = () => performance.timeOrigin + performance.now()

let wire: Wire | undefined

/** Reads the answer to a chat request as the app receives it. */
function tapChat(path: string, method: string) {
  // The send itself: a Bot's chat also follows its Bot's own turn over /agent/chat.
  if (wire || method !== 'POST' || !/(^\/agent\/chat|\/channel-messages)\b/.test(path)) return
  const heard: Wire = { posted: now(), confirmed: 0, phases: [], text: '', pieces: [], ended: 0 }
  let rest = ''

  wire = heard

  return (chunk: Buffer) => {
    const at = now()

    heard.confirmed ||= at
    const frames = (rest + chunk.toString()).split('\n\n')

    rest = frames.pop() ?? ''
    for (const frame of frames) {
      if (!frame.startsWith('data: ')) continue
      const event = JSON.parse(frame.slice(6)) as { type?: string; phase?: string; delta?: string }

      if (event.type === 'phase') heard.phases.push([event.phase ?? '', at])
      if (event.type === 'atlas-turn-complete') heard.ended = at
      if (event.type !== 'text-delta') continue
      heard.text += event.delta ?? ''
      // A piece counts once the space after it shows its number is whole.
      const last = [...heard.text.matchAll(/p(\d+) /g)].at(-1)?.[1]

      if (last && Number(last) > (heard.pieces.at(-1)?.[0] ?? 0))
        heard.pieces.push([Number(last), at])
    }
  }
}

async function api(stack: Stack, path: string, body?: Record<string, unknown>) {
  const response = await fetch(`${stack.apiUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify({ teamId: stack.teamId, ...body }) }),
  })

  if (!response.ok) throw new Error(`${path} answered ${String(response.status)}`)

  return (await response.json()) as unknown
}

async function runtimeOf(stack: Stack, deviceId: string) {
  const { runtimes } = (await api(stack, `/teams/${stack.teamId}/agent-runtimes`)) as {
    runtimes: { id: string; provider?: string; local?: { deviceId: string } }[]
  }
  const runtime = runtimes.find(
    (one) => one.local?.deviceId === deviceId && (one.provider ?? 'claude-code') === 'claude-code',
  )

  if (!runtime) throw new Error('The measured computer lists no agent')

  return runtime.id
}

const results: Record<string, Round[]> = {}
let frames: number[] = []

let desktop: Desktop | undefined
let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack({ redis: process.env.CHAT_LATENCY_REDIS !== '0' })
  const provider = await startProvider()

  writeFileSync(join(artifacts, 'provider-url'), provider.url)
  const me = (await api(stack, '/auth/me')) as { user?: { id: string }; id?: string }
  const toApp = await startLatencyProxy(stack.apiUrl, tapChat)
  const toComputer = await startLatencyProxy(stack.apiUrl)

  // A socket keeps the delay it opened with, and the computer's stays open for the whole run.
  toComputer.latency(RTT)
  const computer = await startSecondComputer(stack, COMPUTER, {
    apiUrl: toComputer.url,
    runtimeDir: fixtureBundle(stack, 'measured'),
    ...signedInAgent(me.user?.id ?? me.id ?? ''),
  })

  await agentOnline(stack, stack.token, computer.deviceId)
  desktop = await startDesktop(toApp.url, { built: BUILT })
  desktop.page.setDefaultTimeout(60_000)
  const { page } = desktop

  for (const step of signInScenarios) await step.run(page, stack)
  let count = 0
  const turn = async (tools: number, opening = '', inBotChat = false): Promise<Round> => {
    const name = `R${String(++count)}`
    const watched = await watchTurn(page, name, PIECES)

    wire = undefined
    await send(
      page,
      `${opening}Reply E2E_STREAM:${[WAIT, PIECES, EVERY, tools].map(String).join()} ${name}`,
    )
    const window = await watched()
    const heard = wire as Wire | undefined
    const times = provider.round(name)
    const started = agentLog(stack).find(
      (entry) => entry.event === 'stream-prompt' && (entry as { round?: string }).round === name,
    ) as { agent: string; at?: number } | undefined

    if (!heard || !times || !started?.at) throw new Error(`${name}: a stage left no time`)
    if (started.agent !== 'measured') throw new Error(`${name} ran on ${started.agent}`)
    const shown = [...heard.text.matchAll(/p(\d+) /g)].map((match) => Number(match[1]))

    if (!inBotChat && shown.join() !== Array.from({ length: PIECES }, (_, n) => n + 1).join())
      throw new Error(`${name}: pieces missing, repeated or out of order: ${shown.join()}`)
    if (window.pieces.at(-1)?.[0] !== PIECES) throw new Error(`${name}: its end never showed`)
    // What a finished turn still saves is not the next one's.
    await page.waitForTimeout(700)

    return { name, wire: heard, provider: times, window, prompt: started.at }
  }
  const open = async () => {
    await newTask(page)
    await pickAgent(page, COMPUTER)
  }
  const many = async (run: () => Promise<Round>) => {
    const rounds: Round[] = []

    while (rounds.length < ROUNDS) rounds.push(await run())

    return rounds
  }

  // Not measured: the app's and the server's own first time.
  await open()
  for (let n = 0; n < 3; n++) await turn(0)
  toApp.latency(RTT)

  if (CASES.has('cold'))
    results.cold = await many(async () => {
      await open()

      return turn(0)
    })
  if (CASES.has('warm') || CASES.has('tools')) {
    await open()
    await turn(0)
    if (CASES.has('warm')) results.warm = await many(() => turn(0))
    if (CASES.has('tools')) results.tools = await many(() => turn(TOOLS))
  }
  if (CASES.has('bot')) {
    const runtime = await runtimeOf(stack, computer.deviceId)

    await api(stack, '/agent/bots', {
      title: BOT,
      avatar: '02-leonardo',
      agentRuntime: 'claude-code',
      runtimeId: runtime,
    })
    // The rail's own button opens Bots; its tab is only for a screen reader.
    await page
      .getByRole('button', { name: /^Conversations/ })
      .first()
      .click()
    await openRow(page, BOT)
    await turn(0, '', true)
    results.bot = await many(() => turn(0, '', true))
  }
  if (CASES.has('long')) {
    await open()
    await turn(0, 'Longa ')
    const session = await sessionFor(stack, 'Longa Reply')

    storeHistory(stack.mongoUri, session.sessionId, session.userId, LONG_WORDS)
    await newTask(page)
    await openRow(page, 'Longa Reply')
    await until('the long history to show', async () => page.getByText('Filler 259').isVisible())
    await turn(0)
    results.long = await many(() => turn(0))
  }
  frames = await idleFrames(page)
  provider.close()
} catch (error) {
  failed = true
  console.error(error)
  console.error(`FAIL: logs and the last screenshot are in ${artifacts}`)
} finally {
  writeReport(results, frames, RTT)
  await desktop?.close()
  await stopAll()
}
process.exit(failed ? 1 : 0)
