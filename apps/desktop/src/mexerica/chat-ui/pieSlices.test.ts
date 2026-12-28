import assert from 'node:assert/strict'
import { test } from 'node:test'

import { tryParseChartPayload } from '../../components/agent/chartPayload.ts'

import { buildPieSlices, MAX_PIE_SLICES } from './pieSlices.ts'

const VALID_PIE = {
  type: 'pie',
  title: 'Share by channel',
  xKey: 'channel',
  series: [{ key: 'value', label: 'Leads' }],
  data: [
    { channel: 'Organic', value: 50 },
    { channel: 'Direct', value: 30 },
    { channel: 'Referral', value: 20 },
  ],
}

test('tryParseChartPayload accepts valid pie and donut payloads', () => {
  assert.ok(tryParseChartPayload(VALID_PIE))
  assert.ok(tryParseChartPayload({ ...VALID_PIE, type: 'donut' }))
})

test('tryParseChartPayload rejects pie/donut with 2 series, negative values, null, or zero total', () => {
  assert.equal(
    tryParseChartPayload({
      ...VALID_PIE,
      series: [{ key: 'value' }, { key: 'extra' }],
      data: [{ channel: 'Organic', value: 10, extra: 5 }],
    }),
    null,
  )
  assert.equal(
    tryParseChartPayload({
      ...VALID_PIE,
      data: [
        { channel: 'Organic', value: 10 },
        { channel: 'Paid', value: -1 },
      ],
    }),
    null,
  )
  assert.equal(
    tryParseChartPayload({
      ...VALID_PIE,
      data: [{ channel: 'Organic', value: null }],
    }),
    null,
  )
  assert.equal(
    tryParseChartPayload({
      ...VALID_PIE,
      data: [{ channel: 'Organic', value: 0 }],
    }),
    null,
  )
})

test('buildPieSlices sorts descending and groups slices above 12 into Other', () => {
  const payload = tryParseChartPayload({
    ...VALID_PIE,
    type: 'donut',
    data: Array.from({ length: 15 }, (_, index) => ({
      channel: `Channel ${String(index + 1)}`,
      value: index + 1,
    })),
  })

  assert.ok(payload)
  const result = buildPieSlices(payload, 'Other')

  assert.ok(result)
  assert.equal(result.slices.length, MAX_PIE_SLICES)
  assert.equal(result.slices[0].name, 'Channel 15')
  assert.equal(result.slices[MAX_PIE_SLICES - 1].name, 'Other')
  assert.equal(result.slices[MAX_PIE_SLICES - 1].value, 1 + 2 + 3 + 4)
  assert.equal(result.total, 120)
})

test('chart categories and headings must also be safe to display as table cells', () => {
  assert.equal(
    tryParseChartPayload({ ...VALID_PIE, data: [{ channel: { label: 'nested' }, value: 20 }] }),
    null,
  )
  assert.equal(tryParseChartPayload({ ...VALID_PIE, series: [{ key: 'value', label: {} }] }), null)
  assert.equal(tryParseChartPayload({ ...VALID_PIE, description: [] }), null)
})
