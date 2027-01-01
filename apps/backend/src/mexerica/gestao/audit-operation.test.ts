import { describe, expect, test } from 'bun:test'

import { auditReadOperation } from './audit-operation'

import type { GestaoAuditFilter } from './audit-read'

const machineId = '11111111-2222-4333-8444-555555555555'

describe('audit read filters', () => {
  test('passes a machine filter to the audit store', async () => {
    const filters: GestaoAuditFilter[] = []
    const operation = auditReadOperation(async (options = {}) => {
      filters.push(options.filter ?? {})

      return { entries: [], nextCursor: null }
    })
    const result = await operation.run({
      decision: {} as never,
      token: 'fixture-token',
      body: { machineId },
      now: new Date('2099-01-01T00:00:00Z'),
      origin: 'https://panel.example.test',
      record: async () => true,
    })

    expect(result.body).toEqual({ entries: [], nextCursor: null })
    expect(filters).toHaveLength(1)
    expect(filters[0]).toMatchObject({ machineId })
  })

  test('refuses an invalid machine filter without reading the audit store', async () => {
    let read = false
    const operation = auditReadOperation(async () => {
      read = true

      return { entries: [], nextCursor: null }
    })
    const result = await operation.run({
      decision: {} as never,
      token: 'fixture-token',
      body: { machineId: 'not-a-machine' },
      now: new Date('2099-01-01T00:00:00Z'),
      origin: 'https://panel.example.test',
      record: async () => true,
    })

    expect(result.status).toBe(400)
    expect(read).toBe(false)
  })
})
