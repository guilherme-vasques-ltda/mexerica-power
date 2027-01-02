// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AsyncLocalStorage } from 'node:async_hooks'

type JobPhase =
  | 'queue.prior_work'
  | 'read.before_first_step'
  | 'read.find_target'
  | 'read.final'
  | 'read.capture'
  | 'wait.target'
  | 'wait.recipient'
  | 'wait.scroll'
  | 'wait.page'
  | 'wait.menu_gone'
  | 'wait.page_settled'
  | 'wait.person'
  | 'verify.pre_action'
  | 'verify.before_send'
  | 'verify.after_action'
  | 'wait.proof'
  | 'exec.submit'
  | 'exec.direct'
  | 'final.settle'
  | 'wait.rpc'
  | 'wait.reconnect'

type Scope = 'job' | 'rpc.steps' | 'rpc.steps-wait'
type Row = { name: string; count: number; ms: number }
type Span = { name: JobPhase; from: number; to: number; depth: number }
type Boundary = { step: number | null; at: number }

const enabled = process.env.NUPHOS_E2E === '1' && process.env.MEXERICA_SKYBERGA_TIMING === '1'
const storage = new AsyncLocalStorage<{ spans: Span[]; boundaries: Boundary[]; depth: number }>()
const rounded = (ms: number) => Math.round(ms * 1000) / 1000

export function timingRows(
  scope: Scope | `job.step.${number}`,
  begin: number,
  end: number,
  spans: Span[],
): Row[] {
  const rows = new Map<string, Row>()
  const row = (name: string) => {
    const found = rows.get(name)

    if (found) return found
    const created = { name, count: 0, ms: 0 }
    rows.set(name, created)

    return created
  }
  const between = new Set([begin, end])
  for (const span of spans) {
    between.add(span.from).add(span.to)
    row(span.name).count++
  }
  row('unassigned').count = 1
  row('overlap').count = 1
  const edges = [...between].sort((a, b) => a - b)
  for (let i = 1; i < edges.length; i++) {
    const from = edges[i - 1]!
    const to = edges[i]!
    const active = spans.filter((span) => span.from <= from && span.to >= to)
    const depth = Math.max(-1, ...active.map((span) => span.depth))
    const deepest = new Set(active.filter((span) => span.depth === depth).map((span) => span.name))
    const name = deepest.size === 1 ? [...deepest][0]! : deepest.size ? 'overlap' : 'unassigned'
    row(name).ms += to - from
  }

  return [
    ...[...rows.values()].map(({ name, count, ms }) => ({
      name: `${scope}.${name}`,
      count,
      ms: rounded(ms),
    })),
    { name: `${scope}.wall`, count: 1, ms: rounded(end - begin) },
  ]
}

export const timingStart = () => (enabled ? performance.now() : undefined)
export function timingStep(step: number | null) {
  const current = enabled ? storage.getStore() : undefined

  current?.boundaries.push({ step, at: performance.now() })
}

export function timed<T>(name: JobPhase, run: () => Promise<T>): Promise<T> {
  const current = enabled ? storage.getStore() : undefined
  if (!current) return run()
  const span = { name, depth: current.depth + 1, from: performance.now(), to: 0 }
  const end = () => {
    span.to = performance.now()
    current.spans.push(span)
  }

  return storage.run({ ...current, depth: span.depth }, async () => {
    try {
      return await run()
    } finally {
      end()
    }
  })
}

export function traceTiming<T>(scope: Scope, run: () => Promise<T>, queued?: number): Promise<T> {
  if (!enabled) return run()
  const start = performance.now()
  const begin = queued ?? start
  const spans: Span[] =
    queued === undefined ? [] : [{ name: 'queue.prior_work', depth: 0, from: begin, to: start }]
  const boundaries: Boundary[] = []

  return storage.run({ spans, boundaries, depth: 0 }, async () => {
    try {
      return await run()
    } finally {
      const end = performance.now()
      const perStep = boundaries.flatMap(({ step, at }, i) => {
        if (step === null) return []
        const until = boundaries[i + 1]?.at ?? end
        const contained = spans.filter((span) => span.from >= at && span.to <= until)

        return timingRows(`job.step.${step}`, at, until, contained)
      })

      console.info(
        '[skyberga-step-timing]',
        JSON.stringify([...timingRows(scope, begin, end, spans), ...perStep]),
      )
    }
  })
}
