import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { mcpCallView, sanitizeMcpCall } from './record'

const base = {
  teamId: 'team1',
  serverKind: 'external',
  serverId: 'srv1',
  serverLabel: 'Billing',
  toolName: 'list_invoices',
  sessionId: 'sess1',
  startedAt: new Date('2026-01-01T00:00:00Z'),
  status: 'ok',
}

describe('sanitizeMcpCall', () => {
  test('keeps only the allowlisted fields', () => {
    const clean = sanitizeMcpCall({
      ...base,
      durationMs: 12.4,
      argCount: 2,
      argBytes: 40,
      resultBytes: 100,
      arguments: { token: 'SECRET' },
      result: 'SECRET',
      errorText: 'SECRET',
      headers: { authorization: 'SECRET' },
    })

    expect(Object.keys(clean!).sort((a, b) => a.localeCompare(b))).toEqual(
      [
        'argBytes',
        'argCount',
        'durationMs',
        'resultBytes',
        'serverId',
        'serverKind',
        'serverLabel',
        'sessionId',
        'startedAt',
        'status',
        'teamId',
        'toolName',
      ].sort((a, b) => a.localeCompare(b)),
    )
    expect(JSON.stringify(clean)).not.toContain('SECRET')
  })

  test('leaves unmeasured numbers absent, never zero', () => {
    const clean = sanitizeMcpCall({
      ...base,
      durationMs: undefined,
      argBytes: 'x',
      resultCount: NaN,
    })

    expect(clean).not.toHaveProperty('durationMs')
    expect(clean).not.toHaveProperty('argBytes')
    expect(clean).not.toHaveProperty('resultCount')
  })

  test('error class is only an enumerated value and only on a failure', () => {
    expect(sanitizeMcpCall({ ...base, status: 'failed', errorClass: 'timeout' })?.errorClass).toBe(
      'timeout',
    )
    expect(
      sanitizeMcpCall({ ...base, status: 'failed', errorClass: 'ECONNRESET at 10.0.0.1' }),
    ).not.toHaveProperty('errorClass')
    expect(sanitizeMcpCall({ ...base, errorClass: 'timeout' })).not.toHaveProperty('errorClass')
  })

  test('rejects a malformed name, label, status or time', () => {
    expect(sanitizeMcpCall({ ...base, toolName: 'a b{"x":1}' })).toBeNull()
    expect(sanitizeMcpCall({ ...base, serverLabel: 'https://user:pw@host' })).toBeNull()
    expect(sanitizeMcpCall({ ...base, status: 'weird' })).toBeNull()
    expect(sanitizeMcpCall({ ...base, startedAt: 'now' })).toBeNull()
    expect(sanitizeMcpCall(null)).toBeNull()
  })

  test('the view drops the team and the expiry', () => {
    const view = mcpCallView({ ...base, _id: new ObjectId(), expiresAt: new Date() } as never)

    expect(view).not.toHaveProperty('teamId')
    expect(view).not.toHaveProperty('expiresAt')
  })
})
