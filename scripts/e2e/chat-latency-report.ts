// What run-chat-latency.ts measured, one time per stage, written as chat-latency.json and .md. Every
// process of a run shares one computer's clock, so times of different ones can be subtracted.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { artifacts } from './processes.ts'

import type { ProviderTimes } from './chat-latency-provider.ts'
import type { WindowTimes } from './chat-latency-window.ts'

/** What the stand-in provider was set to: its wait, the pieces of a reply and the time between them. */
export const [WAIT, PIECES, EVERY] = [300, 60, 20]
export const TOOLS = 3
const TOOL_MS = 150

export type Wire = {
  posted: number
  /** The first byte of the answer: the server has the message. */
  confirmed: number
  phases: [string, number][]
  text: string
  pieces: [number, number][]
  ended: number
}
export type Round = {
  name: string
  wire: Wire
  provider: ProviderTimes
  window: WindowTimes
  prompt: number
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

const ms = (value: number) => (Number.isFinite(value) ? value.toFixed(1) : 'none')

/** What was measured, also when a later case failed. */
export function writeReport(results: Record<string, Round[]>, frames: number[], rtt: number) {
  const lines = [
    `A frame of this window, idle: p50 ${ms(quantile(frames, 0.5))} ms, p95 ${ms(quantile(frames, 0.95))} ms.`,
    '',
  ]

  for (const [name, rounds] of Object.entries(results)) {
    const tools = name === 'tools' ? TOOLS : 0
    const set = [
      `${String(rounds.length)} rounds`,
      `round trip ${String(rtt)} ms`,
      `provider wait ${String(WAIT)} ms`,
      `${String(PIECES)} pieces every ${String(EVERY)} ms`,
      `${String(tools)} tools of ${String(TOOL_MS)} ms`,
    ]

    lines.push(
      `**${name}**: ${set.join(', ')}`,
      '',
      '| Stage (ms) | p50 | p90 | p95 | max |',
      '| --- | --: | --: | --: | --: |',
    )
    for (const [stage, values] of Object.entries(stages(rounds, tools))) {
      const cells = [0.5, 0.9, 0.95, 1].map((q) => ms(quantile(values, q)))

      lines.push(`| ${stage} | ${cells.join(' | ')} |`)
    }
    lines.push('')
  }
  const text = lines.join('\n')

  writeFileSync(join(artifacts, 'chat-latency.json'), JSON.stringify({ rtt, frames, results }))
  writeFileSync(join(artifacts, 'chat-latency.md'), text)
  console.log(text)
}
