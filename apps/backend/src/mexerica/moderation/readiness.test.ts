import { expect, test } from 'bun:test'

import { canOfferReports } from './readiness'

const official = 'https://api.mexerica.app'
const config = {
  reports: true,
  privateMode: true,
  operator: '507f1f77bcf86cd799439011',
  linear: { apiKey: 'fixture', teamId: 'fixture' },
}

test('no reporting unless enabled with the private listener, an active reader and the alert destination', async () => {
  let checked = 0
  const ready = async (operator: string) => {
    checked++

    return operator === config.operator
  }

  for (const inactive of [
    { ...config, reports: false },
    { ...config, operator: undefined },
    { ...config, linear: { ...config.linear, apiKey: undefined } },
    { ...config, linear: { ...config.linear, teamId: undefined } },
  ])
    expect(await canOfferReports(inactive, true, official, ready)).toBe(false)
  expect(await canOfferReports(config, false, official, ready)).toBe(false)
  expect(await canOfferReports(config, true, 'https://example.test', ready)).toBe(false)
  expect(checked).toBe(0)
  expect(await canOfferReports(config, true, official, async () => false)).toBe(false)
  expect(await canOfferReports(config, true, official, ready)).toBe(true)
  expect(checked).toBe(1)
})
