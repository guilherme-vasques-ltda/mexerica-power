import { describe, expect, test } from 'bun:test'

import { createChartTool } from '@/lib/agent/tools-skilled/chart-tool'

import { normalizeClientChartTypes, resolveAllowedChartTypes } from './chart-capabilities'

import type { z } from 'zod'

const parseChartInput = (tool: ReturnType<typeof createChartTool>, input: unknown) =>
  (tool.inputSchema as z.ZodTypeAny).safeParse(input)

const SAMPLE_PIE = {
  label: 'Channel share',
  type: 'pie',
  title: 'Leads by channel',
  xKey: 'channel',
  series: [{ key: 'leads', label: 'Leads' }],
  data: [
    { channel: 'Organic', leads: 60 },
    { channel: 'Referral', leads: 25 },
    { channel: 'Direct', leads: 15 },
  ],
}

describe('chart capabilities', () => {
  test('legacy client without chartTypes never receives pie or donut', () => {
    expect(resolveAllowedChartTypes()).toEqual(['area', 'bar', 'line'])
    const legacyTool = createChartTool()
    const parsed = parseChartInput(legacyTool, SAMPLE_PIE)

    expect(parsed.success).toBe(false)
  })

  test('new client announcing pie and donut accepts both valid payloads', () => {
    const allowed = ['area', 'bar', 'line', 'pie', 'donut']
    const tool = createChartTool({ allowedTypes: allowed })

    expect(parseChartInput(tool, SAMPLE_PIE).success).toBe(true)
    expect(parseChartInput(tool, { ...SAMPLE_PIE, type: 'donut' }).success).toBe(true)
  })

  test('pie and donut reject multiple series, negative values, nulls, and zero totals', () => {
    const tool = createChartTool({ allowedTypes: ['area', 'bar', 'line', 'pie', 'donut'] })

    const twoSeries = parseChartInput(tool, {
      ...SAMPLE_PIE,
      series: [{ key: 'leads' }, { key: 'other' }],
      data: [{ channel: 'Organic', leads: 10, other: 5 }],
    })

    expect(twoSeries.success).toBe(false)

    const negative = parseChartInput(tool, {
      ...SAMPLE_PIE,
      data: [
        { channel: 'Organic', leads: 10 },
        { channel: 'Paid', leads: -2 },
      ],
    })

    expect(negative.success).toBe(false)

    const withNull = parseChartInput(tool, {
      ...SAMPLE_PIE,
      data: [{ channel: 'Organic', leads: null }],
    })

    expect(withNull.success).toBe(false)

    const allZero = parseChartInput(tool, {
      ...SAMPLE_PIE,
      data: [{ channel: 'Organic', leads: 0 }],
    })

    expect(allZero.success).toBe(false)
  })

  test('normalizeClientChartTypes ignores unknown values', () => {
    expect(normalizeClientChartTypes(['pie', 'radar', 42, 'pie'])).toEqual(['pie'])
    expect(normalizeClientChartTypes(['unknown'])).toBeUndefined()
    expect(normalizeClientChartTypes('pie')).toBeUndefined()
  })
})
