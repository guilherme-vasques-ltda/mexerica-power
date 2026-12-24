// `bun run e2e:chat-latency`: how long a message takes from Enter to the agent on a connected
// computer, to the provider, and back to the screen, one time per stage. A real Desktop, backend,
// tunnel and OpenAB; the agent and the provider are stand-ins with a known wait and pace, so the
// numbers say what this product adds and nothing about any real provider. Every process is on this
// computer and shares its clock. Writes chat-latency.json and .md; asserts only that each reply
// arrived whole and in order. Holds no real conversation, account or host.
//
// CHAT_LATENCY_ROUNDS (30), CHAT_LATENCY_RTT (0; round trip in ms put between the server and both
// the app and the computer), CHAT_LATENCY_CASES (cold,warm,tools,bot,long), CHAT_LATENCY_REDIS (1),
// CHAT_LATENCY_BUILT (0; 1 runs the app `vite build` left, as people have it, not the dev server's).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { startProvider } from './chat-latency-provider.ts'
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

import type { ProviderTimes } from './chat-latency-provider.ts'
import type { WindowTimes } from './chat-latency-window.ts'
import type { Desktop } from './desktop.ts'
import type { Stack } from './stack.ts'

const ROUNDS = Number(process.env.CHAT_LATENCY_ROUNDS ?? 30)
const RTT = Number(process.env.CHAT_LATENCY_RTT ?? 0)
const CASES = (process.env.CHAT_LATENCY_CASES ?? 'cold,warm,tools,bot,long').split(',')
const COMPUTER = 'E2E measured computer'
const BOT = 'Measured Bot'
const [WAIT, PIECES, EVERY] = [300, 60, 20]
const [TOOLS, TOOL_MS] = [3, 150]
const LONG_WORDS = ' uma mensagem de tamanho comum numa conversa de trabalho'.repeat(8)
const now = () => performance.timeOrigin + performance.now()

type Wire = {
  posted: number
  /** The first byte of the answer: the server has the message. */
  confirmed: number
  phases: [string, number][]
  text: string
  pieces: [number, number][]
  ended: number
}
type Round = {
  name: string
  wire: Wire
  provider: ProviderTimes
  window: WindowTimes
  prompt: number
}

let wire: Wire | undefined

/** Reads the answer to a chat request as the app receives it. */
function tapChat(path: string, method: string) {
  // The send itself: a Bot's chat also follows its Bot's own turn over /agent/chat.
  if (wire || method !== 'POST' || !/^\/agent\/chat\b|\/channel-messages\b/.test(path))
    return undefined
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

const quantile = (values: number[], q: number) =>
  [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * q) - 1)] ?? NaN
/** When piece `n` had arrived: it may have come together with a later one. */
const reached = (pieces: [number, number][], n: number) =>
  pieces.find(([piece]) => piece >= n)?.[1] ?? NaN

function stages(rounds: Round[], tools: number): Record<string, number[]> {
  const each = (value: (round: Round) => number) => rounds.map(value)
  const first = (round: Round) => reached(round.window.pieces, 1)
  const injected = WAIT + tools * TOOL_MS

  return {
    'Enter to message on screen': each(({ window }) => window.bubble - window.submitted),
    'Enter to request at the server': each((r) => r.wire.posted - r.window.submitted),
    'Request to confirmation': each((r) => r.wire.confirmed - r.wire.posted),
    'Request to agent': each((r) => r.prompt - r.wire.posted),
    'Agent to provider (tools included)': each((r) => r.provider.asked - r.prompt),
    'Provider to its first piece (set)': each((r) => r.provider.wrote[0]! - r.provider.asked),
    'First piece to the app': each((r) => reached(r.wire.pieces, 1) - r.provider.wrote[0]!),
    'App to first text on screen': each((r) => first(r) - reached(r.wire.pieces, 1)),
    'First piece written to first text on screen': each((r) => first(r) - r.provider.wrote[0]!),
    'Last piece written to whole text on screen': each(
      (r) => reached(r.window.pieces, PIECES) - r.provider.wrote.at(-1)!,
    ),
    'TOTAL Enter to first text': each((r) => first(r) - r.window.submitted),
    'ADDED (total less what was set)': each((r) => first(r) - r.window.submitted - injected),
    'Any piece, provider to screen': rounds.flatMap((r) =>
      r.provider.wrote.map((at, n) => reached(r.window.pieces, n + 1) - at),
    ),
    'Longest pause on screen': each((r) =>
      Math.max(0, ...r.window.pieces.slice(1).map(([, at], n) => at - r.window.pieces[n]![1])),
    ),
    'Last piece to turn over on screen': each((r) => r.window.ended - r.provider.wrote.at(-1)!),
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

/** What was measured, also when a later case failed. */
function report() {
  const ms = (value: number) => (Number.isFinite(value) ? value.toFixed(1) : 'none')
  const lines = [
    `A frame of this window, idle: p50 ${ms(quantile(frames, 0.5))} ms, p95 ${ms(quantile(frames, 0.95))} ms.`,
    '',
    ...Object.entries(results).flatMap(([name, rounds]) => [
      `**${name}**: ${String(rounds.length)} rounds, round trip ${String(RTT)} ms, provider wait ${String(WAIT)} ms, ${String(PIECES)} pieces every ${String(EVERY)} ms${name === 'tools' ? `, ${String(TOOLS)} tools of ${String(TOOL_MS)} ms` : ''}`,
      '',
      '| Stage (ms) | p50 | p90 | p95 | max |',
      '| --- | --: | --: | --: | --: |',
      ...Object.entries(stages(rounds, name === 'tools' ? TOOLS : 0)).map(
        ([stage, values]) =>
          `| ${stage} | ${[0.5, 0.9, 0.95, 1].map((q) => ms(quantile(values, q))).join(' | ')} |`,
      ),
      '',
    ]),
  ]

  writeFileSync(join(artifacts, 'chat-latency.json'), JSON.stringify({ RTT, frames, results }))
  writeFileSync(join(artifacts, 'chat-latency.md'), lines.join('\n'))
  console.log(readFileSync(join(artifacts, 'chat-latency.md'), 'utf8'))
}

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
  desktop = await startDesktop(toApp.url, { built: process.env.CHAT_LATENCY_BUILT === '1' })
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

  if (CASES.includes('cold'))
    results.cold = await many(async () => {
      await open()

      return turn(0)
    })
  if (CASES.includes('warm') || CASES.includes('tools')) {
    await open()
    await turn(0)
    if (CASES.includes('warm')) results.warm = await many(() => turn(0))
    if (CASES.includes('tools')) results.tools = await many(() => turn(TOOLS))
  }
  if (CASES.includes('bot')) {
    const runtime = await runtimeOf(stack, computer.deviceId)

    await api(stack, '/agent/bots', {
      title: BOT,
      avatar: '02-leonardo',
      agentRuntime: 'claude-code',
      runtimeId: runtime,
    })
    // The rail's own button opens Bots; its tab is only for a screen reader.
    await page.getByRole('button', { name: /^Bots/ }).first().click()
    await openRow(page, BOT)
    await turn(0, '', true)
    results.bot = await many(() => turn(0, '', true))
  }
  if (CASES.includes('long')) {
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
  report()
  await desktop?.close()
  await stopAll()
}
process.exit(failed ? 1 : 0)
