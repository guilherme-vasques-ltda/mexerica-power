// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ceilingReason, choiceDetails, choiceLine } from './choice-labels'
import { stepLabel, stepReason } from './labels'
import { parseTower } from './parse-tower'
import { requestNeedsYou } from './request-status'
import { StepChoice } from './StepChoice'

const mac = { agent: 'Claude Code', computer: 'Mac' }
const mini = { agent: 'Claude Code', computer: 'Mac mini' }
const read = (fields: object) =>
  parseTower({
    items: [],
    requests: [
      {
        id: 'r1',
        status: 'running',
        canStop: true,
        steps: [{ title: 'A', status: 'running', ...fields }],
      },
    ],
  }).requests[0]!
const choiceOf = (choice: object) => read({ route: { reason: 'x', choice } }).steps[0]!.choice!

test('the line says which AI, why and how much of the plan was used, and nothing else', () => {
  const rule = choiceOf({
    ai: mac,
    model: 'sonnet',
    why: 'rule',
    usedPercent: 42,
    sharedWith: [mini],
  })

  expect(choiceLine(rule)).toBe(
    'Claude Sonnet on Mac · by this Agent’s rule · 42% of the plan used',
  )
  expect(choiceDetails(rule)).toEqual([
    '42% of the plan was already used when this step started.',
    'The same plan is used by: Claude on Mac mini.',
  ])
  expect(choiceLine(choiceOf({ ai: mac, model: 'claude-opus-5-6', why: 'own' }))).toBe(
    'Claude Opus 5.6 on Mac · this Agent’s usual AI',
  )
})

test('a missing reading is said only in the detail', () => {
  const codex = choiceOf({ ai: { agent: 'Codex', computer: 'Mac' }, why: 'own' })

  expect(choiceLine(codex)).toBe('Codex on Mac · this Agent’s usual AI')
  expect(choiceDetails(codex)).toEqual(['Plan usage was not reported when this step started.'])
})

test('a replacement names the first, and a shared plan shows when it decided or is near its end', () => {
  const base = { ai: mini, why: 'fallback', insteadOf: mac }

  expect(choiceLine(choiceOf({ ...base, usedPercent: 18, sharedWith: [mac] }))).toBe(
    'Claude on Mac mini · the one on Mac was not available · 18% of the plan used',
  )
  expect(choiceLine(choiceOf({ ...base, ai: mac, insteadOf: { ...mac, account: 'Work' } }))).toBe(
    'Claude on Mac · Work was not available',
  )
  expect(
    choiceLine(choiceOf({ ...base, spentTogether: [mac, { ...mac, computer: 'Box' }] })),
  ).toContain('Claude on Mac, Claude on Box share a plan that ran out')
  expect(
    choiceLine(choiceOf({ ai: mac, why: 'own', usedPercent: 85, sharedWith: [mini] })),
  ).toContain('85% of the plan used · shared with Claude on Mac mini')
})

test('an older server keeps its text', () => {
  const step = read({ route: { reason: 'server text' } }).steps[0]!

  expect(renderToStaticMarkup(<StepChoice step={step} />)).toContain('server text')
  expect(renderToStaticMarkup(<StepChoice step={read({}).steps[0]!} />)).toBe('')
})

test('a step held by a ceiling did not fail: it has not started and needs the person', () => {
  const ceiling = { kind: 'unmeasured', receipt: 'r' }
  const request = read({ status: 'waiting', reason: 'server text', ceiling })
  const [step] = request.steps

  expect(stepLabel(step!)).toBe('Not started')
  expect(stepReason(step!, 'Notas')).toBe(ceilingReason('unmeasured', 'Notas'))
  expect(stepReason(step!)).toBe('server text')
  expect(requestNeedsYou(request)).toBe(true)
  expect(requestNeedsYou(read({ status: 'waiting' }))).toBe(false)
  const retry = read({ status: 'waiting', ceiling: { ...ceiling, started: true } })

  expect(stepLabel(retry.steps[0]!)).toBe('Waiting')
})
