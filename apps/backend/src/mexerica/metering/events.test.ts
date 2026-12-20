import { describe, expect, test } from 'bun:test'

import { costOf, usageEvent } from './events'

import type { UsageInput } from './events'

const at = new Date('2026-12-01T10:00:00Z')
const base: UsageInput = {
  requestId: 'r1',
  service: 'voice-live',
  provider: 'openai',
  payerUserId: 'payer',
  keySource: 'ours',
  units: { seconds: 120 },
  ok: true,
  at,
}
const priced = { prices: { 'voice-live': { seconds: 0.001 } }, priceVersion: 'v1' }

describe('usage cost', () => {
  test('units at the table price, with its version', () => {
    expect(costOf(base, priced)).toEqual({ costUsd: 0.12, priceVersion: 'v1' })
  })

  test("the person's own key costs nothing, whatever the table says", () => {
    expect(costOf({ ...base, keySource: 'own' }, priced)).toEqual({
      costUsd: null,
      priceVersion: null,
    })
  })

  test("without a table price, the caller's estimate, else no cost", () => {
    const empty = { prices: {}, priceVersion: null }

    expect(costOf({ ...base, estimatedCostUsd: 0.5 }, empty).costUsd).toBe(0.5)
    expect(costOf(base, empty).costUsd).toBeNull()
  })

  test('an event the table prices none of the units of falls back to the estimate', () => {
    expect(costOf({ ...base, units: { chars: 5 } }, priced)).toEqual({
      costUsd: null,
      priceVersion: null,
    })
  })

  test('a unit missing from the table costs nothing', () => {
    expect(costOf({ ...base, units: { seconds: 10, chars: 5 } }, priced).costUsd).toBeCloseTo(0.01)
  })

  test('free web-search calls ($0 estimate) are never billed by a queries price table', () => {
    const webPriced = { prices: { 'web-search': { queries: 0.005 } }, priceVersion: 'v1' }

    expect(
      costOf(
        { service: 'web-search', keySource: 'ours', units: { queries: 1 }, estimatedCostUsd: 0 },
        webPriced,
      ),
    ).toEqual({ costUsd: 0, priceVersion: null })

    expect(
      costOf(
        {
          service: 'web-search',
          keySource: 'ours',
          units: { queries: 1 },
          estimatedCostUsd: 0.008,
        },
        webPriced,
      ),
    ).toEqual({ costUsd: 0.005, priceVersion: 'v1' })
  })
})

describe('usage event', () => {
  test('one id per service and request, the actor only when not the payer', () => {
    const event = usageEvent({ ...base, actorUserId: 'payer', teamId: 't1' }, priced)

    expect(event).toMatchObject({
      _id: 'voice-live:r1',
      actorUserId: null,
      teamId: 't1',
      botId: null,
      status: 'ok',
      costUsd: 0.12,
    })
    expect(usageEvent({ ...base, actorUserId: 'other' }, priced).actorUserId).toBe('other')
  })

  test('keeps only positive, finite units and marks a failure', () => {
    const event = usageEvent(
      { ...base, ok: false, units: { seconds: 0, chars: Number.NaN, inputTokens: 3 } },
      priced,
    )

    expect(event.units).toEqual({ inputTokens: 3 })
    expect(event.status).toBe('failed')
  })

  test('holds ids and counts only', () => {
    expect(Object.keys(usageEvent(base, priced)).sort((a, b) => a.localeCompare(b))).toEqual(
      [
        '_id',
        'actorUserId',
        'at',
        'botId',
        'costUsd',
        'keySource',
        'model',
        'payerUserId',
        'priceVersion',
        'provider',
        'service',
        'status',
        'teamId',
        'units',
      ].sort((a, b) => a.localeCompare(b)),
    )
  })
})
