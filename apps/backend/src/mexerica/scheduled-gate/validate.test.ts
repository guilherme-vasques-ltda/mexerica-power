import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { parseScheduledGate } from './validate'

const OWNER = 'user-owner-1'

function expectAppError(fn: () => unknown, status: 400 | 403, code: string) {
  try {
    fn()
    throw new Error(`Expected AppError(${String(status)}, ${code})`)
  } catch (err) {
    expect(err).toBeInstanceOf(AppError)
    const appErr = err as AppError

    expect(appErr.status).toBe(status)
    expect(appErr.code).toBe(code)
  }
}

describe('parseScheduledGate (MEP-1207)', () => {
  test('accepts exec gate from human owner and stamps ownerConsent', () => {
    const gate = parseScheduledGate(
      { kind: 'exec', command: '/usr/bin/true', args: ['--quiet'], timeoutMs: 5_000 },
      { userId: OWNER },
      OWNER,
    )

    expect(gate.kind).toBe('exec')
    if (gate.kind === 'exec') {
      expect(gate.command).toBe('/usr/bin/true')
      expect(gate.args).toEqual(['--quiet'])
      expect(gate.timeoutMs).toBe(5_000)
      expect(gate.ownerConsent.approvedBy).toBe(OWNER)
      expect(gate.ownerConsent.approvedAt).toBeInstanceOf(Date)
    }
  })

  test('rejects agent caller creating exec gate', () => {
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', ownerConsent: { approvedBy: OWNER } },
          { userId: OWNER, agentCaller: true },
          OWNER,
        ),
      403,
      'gate_owner_consent_required',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true' },
          { userId: OWNER, sessionId: 'sess-123' },
          OWNER,
        ),
      403,
      'gate_owner_consent_required',
    )
  })

  test('rejects missing consent flag or different user configuring exec gate', () => {
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', ownerConsent: false },
          OWNER,
          OWNER,
        ),
      403,
      'gate_owner_consent_required',
    )
    expectAppError(
      () => parseScheduledGate({ kind: 'exec', command: '/usr/bin/true' }, 'other-user', OWNER),
      403,
      'gate_owner_consent_required',
    )
  })

  test.each([
    'sh',
    '/bin/sh',
    'bash',
    '/usr/bin/bash',
    'zsh',
    'dash',
    'fish',
    'ksh',
    'csh',
    'tcsh',
    'cmd',
    'cmd.exe',
    'powershell',
    'pwsh',
    'wsl',
    'env',
    '/usr/bin/env',
  ])('rejects shell binary %s', (command) => {
    expectAppError(
      () => parseScheduledGate({ kind: 'exec', command }, OWNER, OWNER),
      400,
      'invalid_scheduled_gate',
    )
  })

  test('rejects NUL bytes, newlines, and excessive args', () => {
    expectAppError(
      () => parseScheduledGate({ kind: 'exec', command: '/usr/bin/true\0bad' }, OWNER, OWNER),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () => parseScheduledGate({ kind: 'exec', command: '/usr/bin/true\nwhoami' }, OWNER, OWNER),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', args: ['a\0b'] },
          OWNER,
          OWNER,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', args: Array.from({ length: 33 }, () => 'x') },
          OWNER,
          OWNER,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', timeoutMs: 500 },
          OWNER,
          OWNER,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', timeoutMs: 60_001 },
          OWNER,
          OWNER,
        ),
      400,
      'invalid_scheduled_gate',
    )
  })

  test('accepts valid HTTPS http gate with defaults', () => {
    const gate = parseScheduledGate(
      { kind: 'http', url: 'https://status.example.com/health', expectBodyContains: 'ok' },
      OWNER,
      OWNER,
    )

    expect(gate).toEqual({
      kind: 'http',
      url: 'https://status.example.com/health',
      method: 'GET',
      expectStatus: 200,
      expectBodyContains: 'ok',
    })
  })

  test.each([
    'http://example.com/check',
    'https://user:pass@example.com/check',
    'https://localhost/check',
    'https://127.0.0.1/check',
    'https://10.0.0.5/check',
    'https://172.16.0.1/check',
    'https://192.168.1.10/check',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/check',
    'https://[::ffff:127.0.0.1]/check',
    'https://service.local/check',
    'https://service.internal/check',
  ])('rejects unsafe http gate url %s', (url) => {
    expectAppError(
      () => parseScheduledGate({ kind: 'http', url }, OWNER, OWNER),
      400,
      'invalid_scheduled_gate',
    )
  })

  test('rejects expectBodyContains on HEAD request', () => {
    expectAppError(
      () =>
        parseScheduledGate(
          {
            kind: 'http',
            url: 'https://status.example.com/health',
            method: 'HEAD',
            expectBodyContains: 'ok',
          },
          OWNER,
          OWNER,
        ),
      400,
      'invalid_scheduled_gate',
    )
  })
})
