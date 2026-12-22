import assert from 'node:assert/strict'
import { test } from 'node:test'

import { statusText } from './statusSentence.ts'

import type { TeamStatusSummary } from './statusSummary.ts'

const now = new Date('2026-12-21T12:00:00.000Z')
const env = { now, locale: 'en', zone: 'UTC', time: (at: Date) => at.toISOString().slice(11, 16) }
const summary = (facts: TeamStatusSummary['facts'], asOf = '2026-12-21T11:30:00.000Z') => ({
  asOf,
  windowStart: '2026-12-14T11:30:00.000Z',
  windowDays: 7 as const,
  facts,
})

test('the first line says the questions waiting, with the server number as it is', () => {
  assert.deepEqual(statusText(summary({ questionsWaitingForYou: 1 }), env)?.lines, [
    'Now: 1 question waiting for you.',
  ])
  assert.deepEqual(statusText(summary({ questionsWaitingForYou: 12, tasksDone: 3 }), env)?.lines, [
    'Now: 12 questions waiting for you.',
    'Last 7 days: 3 tasks done.',
  ])
})

test('the week line shows done tasks in the window, with singular and plural', () => {
  assert.deepEqual(statusText(summary({ tasksDone: 1 }), env)?.lines, ['Last 7 days: 1 task done.'])
  assert.deepEqual(statusText(summary({ tasksDone: 4 }), env)?.lines, [
    'Last 7 days: 4 tasks done.',
  ])
})

test('a fact that is not known is left out, and a known zero is left out too', () => {
  assert.deepEqual(statusText(summary({ questionsWaitingForYou: 2, tasksDone: 0 }), env)?.lines, [
    'Now: 2 questions waiting for you.',
  ])
})

test('no questions waiting, known, is the quiet sentence', () => {
  assert.deepEqual(statusText(summary({ questionsWaitingForYou: 0, tasksDone: 0 }), env)?.lines, [
    'Now: no questions waiting for you.',
  ])
})

test('a server that still sends conversations in progress or spend shows neither', () => {
  const facts = { runningNow: 3, spentUsd: 2.1, tasksDone: 1 } as TeamStatusSummary['facts']

  assert.deepEqual(statusText(summary(facts), env)?.lines, ['Last 7 days: 1 task done.'])
})

test('nothing known shows nothing', () => {
  assert.equal(statusText(summary({}), env), null)
  assert.equal(statusText(summary({ tasksDone: 0 }), env), null)
})

test('the seal shows the time when the count is from today in the viewer zone', () => {
  const seal = statusText(summary({ tasksDone: 1 }, '2026-12-21T12:30:00.000Z'), {
    ...env,
    zone: 'America/Sao_Paulo',
  })?.seal

  assert.equal(seal, "From this team's conversations you can open · updated at 12:30")
  assert.match(seal ?? '', /^From this team's conversations you can open/u)
})

test('across a time-zone midnight the seal names the date of an earlier day', () => {
  const seal = statusText(summary({ tasksDone: 1 }, '2026-12-21T02:30:00.000Z'), {
    ...env,
    zone: 'America/Sao_Paulo',
  })?.seal

  assert.equal(seal, "From this team's conversations you can open · updated Dec 20 at 02:30")
})
