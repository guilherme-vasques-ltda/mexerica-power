import { TurnBudget } from './budget'
import { AdvisorTurn } from './pilot'

import type { AdviceRequest, Observation } from './pilot'

type Output = { values: number[]; rejected: number[] }
type Task = { id: string; input: string[]; expected: Output }
type Strategy = 'execution' | 'strong' | 'combined'
type Attempt = { role: 'execution' | 'advice'; cost: number }
type Run = {
  task: string
  valid: boolean
  firstValid: boolean
  checks: number
  latency: number
  attempts: Attempt[]
}

const tasks: Task[] = [
  { id: 'integers', input: ['10', '2', '9'], expected: { values: [10, 2, 9], rejected: [] } },
  { id: 'repeated', input: ['3', '3', '0'], expected: { values: [3, 3, 0], rejected: [] } },
  { id: 'lower-bound', input: ['-100', '12'], expected: { values: [-100, 12], rejected: [] } },
  { id: 'upper-bound', input: ['4', '100'], expected: { values: [4, 100], rejected: [] } },
  { id: 'empty', input: [], expected: { values: [], rejected: [] } },
  { id: 'space', input: [' 7', '16 '], expected: { values: [7, 16], rejected: [] } },
  { id: 'comma', input: ['-1,5', '4'], expected: { values: [-1.5, 4], rejected: [] } },
  { id: 'dot', input: ['2.75', '0.1'], expected: { values: [2.75, 0.1], rejected: [] } },
  {
    id: 'out-of-range',
    input: ['101', '-101', '42'],
    expected: { values: [42], rejected: [0, 1] },
  },
  { id: 'invalid', input: ['2', 'x'], expected: { values: [2], rejected: [1] } },
  { id: 'blank', input: [' ', '0'], expected: { values: [0], rejected: [0] } },
  { id: 'explicit-plus', input: ['+14', '9'], expected: { values: [14, 9], rejected: [] } },
  {
    id: 'mixed',
    input: [' 0,5 ', '9', ' -3 ', '9', '--4'],
    expected: { values: [0.5, 9, -3, 9], rejected: [4] },
  },
]

const FAST = { cost: 3, ms: 90 }
const STRONG = { cost: 12, ms: 260 }
const ADVICE = { cost: 8, ms: 210 }
const WITHIN_RANGE = (value: number) => Number.isFinite(value) && Math.abs(value) <= 100

function normalize(input: string[], strong: boolean): Output {
  const output: Output = { values: [], rejected: [] }
  const syntax = strong ? /^[+-]?\d+(?:[.,]\d+)?$/ : /^-?\d+(?:[.,]\d+)?$/

  for (const [index, raw] of input.entries()) {
    const text = raw.trim()
    const value = Number(text.replace(',', '.'))

    if (syntax.test(text) && WITHIN_RANGE(value)) output.values.push(value)
    else output.rejected.push(index)
  }

  return output
}

function sameValues(a: number[], b: number[]) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function score(output: Output | undefined, expected: Output): number {
  if (!output) return 0

  return (
    Number(sameValues(output.values, expected.values)) +
    Number(sameValues(output.rejected, expected.rejected)) +
    Number(output.values.every(WITHIN_RANGE))
  )
}

function localAdapter(charge: () => void) {
  return {
    model: 'strong',
    maximumCost: ADVICE.cost,
    consult(request: AdviceRequest) {
      charge()
      const risk = request.context.reason === 'classified-risk'

      return Promise.resolve({
        outputTokens: 20,
        body: {
          steps: [risk ? 'check-preconditions' : 'try-alternative', 'review-result'],
          risk: risk ? 'unverified-effect' : 'repeat-failure',
          stop: 'validation-failed',
        },
        receipt: { call: request.call, role: 'advice', cost: ADVICE.cost, source: 'separate' },
      } as const)
    },
  }
}

function fastExecutor(input: string[]) {
  if (!input.every((text) => /^-?\d+$/.test(text))) return { risky: false }
  const values = input.map(Number)

  if (values.some((value) => !WITHIN_RANGE(value))) return { risky: true }

  return { risky: false, output: { values, rejected: [] } }
}

async function run(task: Task, strategy: Strategy): Promise<Run> {
  let latency = 0
  let timer: { due: number; action: () => void } | undefined
  const attempts: Attempt[] = []
  const charge = (role: Attempt['role'], price: typeof FAST) => {
    attempts.push({ role, cost: price.cost })
    latency += price.ms
    if (timer && latency >= timer.due) timer.action()
  }
  const strong = strategy === 'strong'

  charge('execution', strong ? STRONG : FAST)
  const fast = fastExecutor(task.input)
  const first = strong ? normalize(task.input, true) : fast.output
  const firstValid = score(first, task.expected) === 3
  let output = first

  if (!first && !strong) {
    const turn = new AdvisorTurn({
      channel: 'human-chat',
      consent: true,
      team: 'synthetic',
      bot: 'comparison',
      selectedExecutor: 'execution',
      policy: {
        team: 'synthetic',
        bot: 'comparison',
        enabled: strategy === 'combined',
        executor: 'execution',
        advisor: 'strong',
        maxCost: ADVICE.cost,
        reasons: ['repeated-error', 'classified-risk'],
      },
      adapter: localAdapter(() => {
        charge('advice', ADVICE)
      }),
      budget: new TurnBudget({
        ceiling: 4 * FAST.cost + ADVICE.cost,
        executorFloor: 4 * FAST.cost,
      }),
      clock: {
        now: () => latency,
        after(ms, action) {
          const scheduled = { due: latency + ms, action }

          timer = scheduled

          return () => {
            if (timer === scheduled) timer = undefined
          }
        },
      },
      signal: new AbortController().signal,
    })
    const step: Observation = fast.risky
      ? {
          sequence: 1,
          step: 1,
          phase: 'verify',
          kind: 'before-action',
          risk: 'unverified-effect',
          pause: 'safe',
        }
      : {
          sequence: 1,
          step: 1,
          phase: 'execute',
          kind: 'failure',
          error: 'check-failed',
          pause: 'safe',
        }
    let result = await turn.observe(step)

    if (step.kind === 'failure') {
      charge('execution', FAST)
      result = await turn.observe({ ...step, sequence: 2 })
    }
    if (result.kind === 'advised') {
      charge('execution', FAST)
      if (
        result.advice.steps[0] === 'try-alternative' ||
        result.advice.steps[0] === 'check-preconditions'
      ) {
        output = normalize(task.input, false)
      }
    }
  }
  const checks = score(output, task.expected)

  return { task: task.id, valid: checks === 3, firstValid, checks, latency, attempts }
}

export function summarize(runs: Run[]) {
  const times = runs.map(({ latency }) => latency).sort((a, b) => a - b)
  const valid = runs.filter((result) => result.valid).length
  const totalCost = runs
    .flatMap(({ attempts }) => attempts)
    .reduce((sum, attempt) => sum + attempt.cost, 0)

  return {
    tasks: runs.length,
    valid,
    completionRate: runs.length ? valid / runs.length : null,
    totalCost,
    costPerValid: valid ? totalCost / valid : null,
    p95Ms: times[Math.ceil(times.length * 0.95) - 1] ?? null,
    recovered: runs.filter((result) => !result.firstValid && result.valid).length,
    initiallyInvalid: runs.filter((result) => !result.firstValid).length,
    quality: runs.length
      ? runs.reduce((sum, result) => sum + result.checks, 0) / (3 * runs.length)
      : null,
  }
}

export async function runExperiment() {
  const strategies: Strategy[] = ['execution', 'strong', 'combined']

  return Promise.all(
    strategies.map(async (strategy) => {
      const runs = await Promise.all(tasks.map((task) => run(task, strategy)))

      return { strategy, runs, metrics: summarize(runs) }
    }),
  )
}
