import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { sanitizeScheduledGateForRead } from './guards'
import { parseScheduledGate } from './validate'

import type { ScheduledGate } from './types'

const OWNER = 'user-owner-1'
const ALLOWLIST = ['/usr/bin/true']
const HTTP_ON = { httpGatesEnabled: true }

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
  test('accepts allowlisted exec gate from human owner with explicit ownerConsent: true', () => {
    const gate = parseScheduledGate(
      {
        kind: 'exec',
        command: '/usr/bin/true',
        args: ['--quiet'],
        timeoutMs: 5_000,
        ownerConsent: true,
      },
      { userId: OWNER },
      OWNER,
      { execCommandAllowlist: ALLOWLIST },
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

  test('rejects exec gate without explicit ownerConsent: true or from agent/other user', () => {
    expectAppError(
      () =>
        parseScheduledGate({ kind: 'exec', command: '/usr/bin/true' }, OWNER, OWNER, {
          execCommandAllowlist: ALLOWLIST,
        }),
      403,
      'gate_owner_consent_required',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', ownerConsent: false },
          OWNER,
          OWNER,
          { execCommandAllowlist: ALLOWLIST },
        ),
      403,
      'gate_owner_consent_required',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', ownerConsent: true },
          { userId: OWNER, agentCaller: true },
          OWNER,
          { execCommandAllowlist: ALLOWLIST },
        ),
      403,
      'gate_owner_consent_required',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', ownerConsent: true },
          { userId: OWNER, sessionId: 'sess-123' },
          OWNER,
          { execCommandAllowlist: ALLOWLIST },
        ),
      403,
      'gate_owner_consent_required',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', ownerConsent: true },
          'other-user',
          OWNER,
          { execCommandAllowlist: ALLOWLIST },
        ),
      403,
      'gate_owner_consent_required',
    )
  })

  test('rejects exec gate when command is not in operator allowlist', () => {
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', ownerConsent: true },
          OWNER,
          OWNER,
          { execCommandAllowlist: [] },
        ),
      403,
      'gate_command_not_allowed',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/python3', ownerConsent: true },
          OWNER,
          OWNER,
          { execCommandAllowlist: ALLOWLIST },
        ),
      403,
      'gate_command_not_allowed',
    )
  })

  test.each([
    'sh',
    'sh.exe',
    '/bin/sh',
    'bash',
    'bash.exe',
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
      () =>
        parseScheduledGate({ kind: 'exec', command, ownerConsent: true }, OWNER, OWNER, {
          execCommandAllowlist: [command],
        }),
      400,
      'invalid_scheduled_gate',
    )
  })

  test('rejects NUL bytes, newlines, excessive args, and out-of-range timeouts', () => {
    const opts = { execCommandAllowlist: ALLOWLIST }

    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true\0bad', ownerConsent: true },
          OWNER,
          OWNER,
          opts,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true\nwhoami', ownerConsent: true },
          OWNER,
          OWNER,
          opts,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', args: ['a\0b'], ownerConsent: true },
          OWNER,
          OWNER,
          opts,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          {
            kind: 'exec',
            command: '/usr/bin/true',
            args: Array.from({ length: 33 }, () => 'x'),
            ownerConsent: true,
          },
          OWNER,
          OWNER,
          opts,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', timeoutMs: 500, ownerConsent: true },
          OWNER,
          OWNER,
          opts,
        ),
      400,
      'invalid_scheduled_gate',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'exec', command: '/usr/bin/true', timeoutMs: 60_001, ownerConsent: true },
          OWNER,
          OWNER,
          opts,
        ),
      400,
      'invalid_scheduled_gate',
    )
  })

  test('refuses http gates while the server keeps them off (the default)', () => {
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'http', url: 'https://status.example.com/health' },
          OWNER,
          OWNER,
        ),
      403,
      'gate_http_disabled',
    )
    expectAppError(
      () =>
        parseScheduledGate(
          { kind: 'http', url: 'https://status.example.com/health' },
          OWNER,
          OWNER,
          { httpGatesEnabled: false },
        ),
      403,
      'gate_http_disabled',
    )
  })

  test('accepts a valid HTTPS http gate when enabled and refuses stored headers', () => {
    const gate = parseScheduledGate(
      { kind: 'http', url: 'https://status.example.com/health', expectBodyContains: 'ok' },
      OWNER,
      OWNER,
      HTTP_ON,
    )

    expect(gate).toEqual({
      kind: 'http',
      url: 'https://status.example.com/health',
      method: 'GET',
      expectStatus: 200,
      expectBodyContains: 'ok',
    })
    expectAppError(
      () =>
        parseScheduledGate(
          {
            kind: 'http',
            url: 'https://status.example.com/health',
            headers: { Authorization: 'Bearer ficticio' },
          },
          OWNER,
          OWNER,
          HTTP_ON,
        ),
      400,
      'invalid_scheduled_gate',
    )
  })

  test('drops header values a legacy stored gate still carries before reading it out', () => {
    const legacy = {
      kind: 'http',
      url: 'https://status.example.com/health',
      headers: { Authorization: 'Bearer ficticio' },
    } as unknown as ScheduledGate
    const safe = sanitizeScheduledGateForRead(legacy)

    expect('headers' in safe).toBe(false)
    expect(JSON.stringify(safe)).not.toContain('ficticio')
  })

  test.each([
    'http://example.com/check',
    'https://user:pass@example.com/check',
    'https://localhost/check',
    'https://localhost./check',
    'https://127.0.0.1/check',
    'https://10.0.0.5/check',
    'https://172.16.0.1/check',
    'https://192.168.1.10/check',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/check',
    'https://[::7f00:1]/check',
    'https://[::ffff:127.0.0.1]/check',
    'https://[64:ff9b::7f00:1]/check',
    'https://[2002:7f00:1::]/check',
    'https://[fe90::1]/check',
    'https://[fec0::1]/check',
    'https://service.local/check',
    'https://service.internal/check',
    'https://192.0.2.10/check',
    'https://198.18.0.1/check',
    'https://[2001:db8::1]/check',
    'https://service.default.svc/check',
  ])('rejects unsafe http gate url %s', (url) => {
    expectAppError(
      () => parseScheduledGate({ kind: 'http', url }, OWNER, OWNER, HTTP_ON),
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
          HTTP_ON,
        ),
      400,
      'invalid_scheduled_gate',
    )
  })
})
