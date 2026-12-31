// Opens a conversation through the real readPersonalCapy over the simulated transport.

import { readPersonalCapy } from '../../../apps/backend/src/mexerica/bot-bridge/personal-capy.ts'

import {
  captain,
  CAPTAIN_ID,
  histories,
  KEY,
  MU,
  OPENINGS,
  page,
  PROJECT_ID,
  REVISION,
  SEED,
  SIGMA,
} from './data.ts'
import { normsinv, percentile, unit } from './latency.ts'

import type { Call, Event, HistoryName } from './data.ts'

function longestChain(calls: Call[]) {
  if (calls.length === 0) return 0
  const ordered = [...calls].sort((a, b) => a.start - b.start || a.end - b.end)
  const chain = ordered.map(() => 1)

  for (let i = 0; i < ordered.length; i++) {
    for (let j = 0; j < i; j++) {
      if (ordered[j]!.end <= ordered[i]!.start) chain[i] = Math.max(chain[i]!, chain[j]! + 1)
    }
  }

  return Math.max(...chain)
}

function send(): Promise<never> {
  return Promise.reject(new Error('simulated transport does not send'))
}

export function transport(name: HistoryName, opening: number) {
  const events = histories[name]
  const seen = new Map<string, number>()
  const calls: Call[] = []
  const pending: { end: number; release: () => void }[] = []
  let now = 0
  // Replies are released one at a time in simulated order, so parallel and chained reads
  // both get the right start time.
  const pump = () => {
    pending.sort((left, right) => left.end - right.end)
    const reply = pending.shift()!

    now = reply.end
    reply.release()
    if (pending.length) setImmediate(pump)
  }
  const get = async (path: `/${string}`, received: string) => {
    if (received !== KEY) throw new Error('simulated transport rejected the key')
    const occurrence = seen.get(path) ?? 0

    seen.set(path, occurrence + 1)
    const delayMs = Math.max(
      1,
      Math.round(
        Math.exp(MU + SIGMA * normsinv(unit(`${SEED}|${name}|${opening}|${occurrence}|${path}`))),
      ),
    )
    const start = now
    const url = new URL(path, 'https://measure.invalid')
    const body =
      path.startsWith('/threads/') && path.includes('/messages?')
        ? page(events, url.searchParams)
        : captain
    const bytes = Buffer.byteLength(JSON.stringify(body))
    const end = start + delayMs

    calls.push({ path, start, end, bytes, delayMs })

    return new Promise<unknown>((done) => {
      pending.push({ end, release: () => done(body) })
      if (pending.length === 1) setImmediate(pump)
    })
  }

  return { calls, get, send, elapsed: () => now }
}

async function openOnce(name: HistoryName, opening: number) {
  const sim = transport(name, opening)
  const started = sim.elapsed()
  const result = await readPersonalCapy(
    {
      kind: 'capy-history',
      revision: REVISION,
      captain: CAPTAIN_ID,
      projectId: PROJECT_ID,
    },
    async () => ({ revision: REVISION, open: () => KEY }),
    sim.get,
    sim.send,
  )

  if (!('items' in result)) throw new Error('history read did not return messages')

  return {
    ms: sim.elapsed() - started,
    calls: sim.calls,
    visible: result.items.length,
    bytes: sim.calls.reduce((sum, call) => sum + call.bytes, 0),
  }
}

function sameTrace(left: Call[], right: Call[]) {
  return (
    left.length === right.length &&
    left.every(
      (call, index) => call.path === right[index]?.path && call.delayMs === right[index]?.delayMs,
    )
  )
}

export async function measureHistory(name: HistoryName) {
  const times: number[] = []
  const callCounts: number[] = []
  const chains: number[] = []
  const bytes: number[] = []
  const visible: number[] = []
  const delays: number[] = []
  let trace: Call[] = []

  for (let opening = 0; opening < OPENINGS; opening++) {
    const read = await openOnce(name, opening)
    const again = await openOnce(name, opening)

    if (!sameTrace(read.calls, again.calls) || read.ms !== again.ms)
      throw new Error(`${name} opening ${String(opening)} was not repeatable`)
    times.push(read.ms)
    callCounts.push(read.calls.length)
    chains.push(longestChain(read.calls))
    bytes.push(read.bytes)
    visible.push(read.visible)
    delays.push(...read.calls.map((call) => call.delayMs))
    if (opening === 0) trace = read.calls
  }

  return {
    history: name,
    events: histories[name].length,
    sources: countSources(histories[name]),
    openings: OPENINGS,
    timeToFirstMessagesMs: { p50: percentile(times, 50), p95: percentile(times, 95) },
    providerCallsPerOpening: unique(callCounts),
    longestSequentialChain: unique(chains),
    bytesReadPerOpening: unique(bytes),
    visibleMessages: unique(visible),
    trace: trace.map((call) => ({
      path: call.path,
      delayMs: call.delayMs,
      start: call.start,
      end: call.end,
      bytes: call.bytes,
    })),
    delays,
  }
}

function countSources(events: Event[]) {
  const counts = { user: 0, assistant: 0, tool: 0 }

  for (const event of events) counts[event.source] += 1

  return counts
}

function unique(values: number[]) {
  const set = [...new Set(values)]

  return set.length === 1 ? set[0]! : { min: Math.min(...values), max: Math.max(...values) }
}
