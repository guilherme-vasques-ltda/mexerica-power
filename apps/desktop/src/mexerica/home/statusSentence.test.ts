import assert from 'node:assert/strict'
import { test } from 'node:test'

import { textInLocale } from '../../i18n/index.ts'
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

test('the now line lists what is running and waiting, with the server numbers as they are', () => {
  assert.deepEqual(statusText(summary({ runningNow: 3, questionsWaitingForYou: 1 }), env)?.lines, [
    '3 conversations in progress and 1 question waiting for you.',
  ])
  assert.deepEqual(statusText(summary({ runningNow: 1, questionsWaitingForYou: 12 }), env)?.lines, [
    '1 conversation in progress and 12 questions waiting for you.',
  ])
})

test('the week line shows done tasks and spend in the window, with singular and plural', () => {
  assert.deepEqual(statusText(summary({ tasksDone: 1 }), env)?.lines, ['Last 7 days: 1 task done.'])
  assert.deepEqual(statusText(summary({ tasksDone: 4, spentUsd: 1234.5 }), env)?.lines, [
    'Last 7 days: 4 tasks done and $1,234.50 spent on AI.',
  ])
})

test('a fact that is not known is left out, and a known zero is left out too', () => {
  assert.deepEqual(statusText(summary({ runningNow: 2, tasksDone: 0 }), env)?.lines, [
    '2 conversations in progress.',
  ])
})

test('nothing running and nothing waiting, both known, is the quiet sentence', () => {
  assert.deepEqual(statusText(summary({ runningNow: 0, questionsWaitingForYou: 0 }), env)?.lines, [
    'Nothing in progress and no questions waiting for you.',
  ])
})

test('nothing known shows nothing', () => {
  assert.equal(statusText(summary({}), env), null)
  assert.equal(statusText(summary({ runningNow: 0 }), env), null)
  assert.equal(statusText(summary({ questionsWaitingForYou: 0, tasksDone: 0 }), env), null)
})

test('the currency follows the app locale', () => {
  const facts = { spentUsd: 1234.5 }

  assert.deepEqual(statusText(summary(facts), env)?.lines, ['Last 7 days: $1,234.50 spent on AI.'])
  assert.deepEqual(statusText(summary(facts), { ...env, locale: 'pt-BR' })?.lines, [
    'Last 7 days: US$\u00a01.234,50 spent on AI.',
  ])
})

test('the seal shows the time when the count is from today in the viewer zone', () => {
  const seal = statusText(summary({ tasksDone: 1 }, '2026-12-21T12:30:00.000Z'), {
    ...env,
    zone: 'America/Sao_Paulo',
  })?.seal

  assert.equal(seal, 'Updated at 12:30 · counts only what you can see')
  assert.match(seal ?? '', /counts only what you can see$/u)
})

test('across a time-zone midnight the seal names the date of an earlier day', () => {
  const seal = statusText(summary({ tasksDone: 1 }, '2026-12-21T02:30:00.000Z'), {
    ...env,
    zone: 'America/Sao_Paulo',
  })?.seal

  assert.equal(seal, 'Updated Dec 20 at 02:30 · counts only what you can see')
})

test('a language the runtime cannot list in joins two facts with its own word for and', async () => {
  const facts = { runningNow: 2, questionsWaitingForYou: 1 }

  assert.equal(Intl.ListFormat.supportedLocalesOf('gn').length, 0)
  assert.deepEqual(statusText(summary(facts), { ...env, locale: 'gn' })?.lines, [
    '2 conversations in progress and 1 question waiting for you.',
  ])
  assert.equal(await textInLocale('{first} and {second}|list', 'gn'), '{first} ha {second}')
})
