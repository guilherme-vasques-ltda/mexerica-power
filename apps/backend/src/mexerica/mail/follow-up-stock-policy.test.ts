import { expect, test } from 'bun:test'

import { followUpBody } from './follow-up-policy'
import { eligibleStock, observeStock } from './follow-up-stock-policy'

import type { StockCondition } from './follow-up-stock-policy'

const time = (minute: number) => new Date(Date.UTC(2027, 0, 3, 12, minute))
const terms: StockCondition = {
  item: 'FACT-42',
  variant: 'azul 38',
  minimum: 2,
  sourceId: crypto.randomUUID(),
  peer: 'customer@example.test',
  startedAt: time(0).toISOString(),
  expiresAt: time(50).toISOString(),
}

test('only a recent crossing reflected in fully available stock confirms the condition', () => {
  const baseline = { ...terms, record: observeStock(terms, 0, time(1)) }
  const partial = { ...baseline, record: observeStock(baseline, 1, time(2)) }
  const reached = { ...partial, record: observeStock(partial, 3, time(3)) }
  const updated = { ...reached, record: observeStock(reached, 4, time(4)) }
  const consumed = { ...updated, record: observeStock(updated, 0, time(5)) }
  const replenished = { ...consumed, record: observeStock(consumed, 2, time(6)) }
  const positiveBaseline = { ...terms, record: observeStock(terms, 3, time(1)) }
  const beforeStart = {
    ...reached,
    record: { ...reached.record, observedAt: time(-1).toISOString() },
  }
  const wrongTime = { ...reached, expiresAt: time(60 * 72).toISOString() }
  const cases = [
    [baseline, time(2), false],
    [positiveBaseline, time(2), false],
    [partial, time(2), false],
    [reached, time(3), true],
    [updated, time(4), true],
    [consumed, time(5), false],
    [replenished, time(6), true],
    [replenished, time(5), false],
    [replenished, time(50), false],
    [beforeStart, time(3), false],
    [wrongTime, time(60 * 24 + 3), false],
  ] as const
  const outcomes = cases.map(([condition, at, expected]) => ({
    proved: Boolean(eligibleStock(condition, at)),
    expected,
  }))

  expect(outcomes.filter(({ proved, expected }) => proved && !expected)).toHaveLength(0)
  expect(outcomes.filter(({ proved, expected }) => expected && !proved)).toHaveLength(0)
  expect(reached.record.episode).toBe(updated.record.episode)
  expect(reached.record.episode).not.toBe(replenished.record.episode)
})

test('a client can specify only the stock terms for its own direct request', () => {
  const save = {
    action: 'save',
    accountId: crypto.randomUUID(),
    messageId: 'a',
    peer: 'customer@example.test',
    dueAt: time(40).toISOString(),
    sentConsent: true,
    timeZone: 'UTC',
    mode: 'mine',
    stockCondition: {
      item: terms.item,
      variant: terms.variant,
      minimum: 2,
      expiresAt: terms.expiresAt,
    },
  } as const

  expect(followUpBody.safeParse(save).success).toBe(true)
  expect(followUpBody.safeParse({ ...save, mode: 'reply' }).success).toBe(false)
  expect(followUpBody.safeParse({ ...save, sentConsent: false }).success).toBe(false)
  expect(
    followUpBody.safeParse({ ...save, stockCondition: { ...save.stockCondition, record: {} } })
      .success,
  ).toBe(false)
  const observation = {
    action: 'recordStock',
    accountId: save.accountId,
    messageId: save.messageId,
    version: crypto.randomUUID(),
    sourceId: terms.sourceId,
    revision: 0,
    available: 2,
  }

  expect(followUpBody.safeParse(observation).success).toBe(true)
  expect(
    followUpBody.safeParse({ ...observation, observedAt: time(2).toISOString() }).success,
  ).toBe(false)
  expect(followUpBody.safeParse({ ...observation, available: -1 }).success).toBe(false)
  expect(followUpBody.safeParse({ ...observation, available: null }).success).toBe(false)
  expect(followUpBody.safeParse({ ...observation, available: undefined }).success).toBe(false)
})
