import { createHash } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { OutboundBlockedError } from '@/lib/net/safe-outbound'

import {
  PRECHECK_MAX_BODY_BYTES,
  PRECHECK_MAX_URL_LENGTH,
  evaluateTriggerPrecheck,
  fetchPrecheckHash,
  parseTriggerPrecheck,
  precheckUrlReason,
  runCronTriggerPrecheck,
  sanitizePrecheckError,
} from './trigger-precheck'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { HostLookup, PinnedRequestInput } from '@/lib/net/safe-outbound'

const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const publicLookup: HostLookup = async () => [{ address: '93.184.216.34', family: 4 }]

function makeCronTrigger(overrides: Partial<AgentTrigger> = {}): AgentTrigger {
  return {
    _id: new ObjectId(),
    userId: new ObjectId().toHexString(),
    teamId: new ObjectId().toHexString(),
    name: 'Status watcher',
    triggerType: 'cron',
    cronExpression: '*/5 * * * *',
    targetSessionId: 'session-1',
    messageTemplate: 'Report status change',
    enabled: true,
    configRevision: 2,
    precheck: { kind: 'http', url: 'https://status.example.com/api/v1/summary.json' },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

describe('precheck URL and config validation', () => {
  test('accepts valid public https URLs for cron triggers', () => {
    expect(
      parseTriggerPrecheck('cron', {
        kind: 'http',
        url: 'https://status.example.com/health?format=json',
      }),
    ).toEqual({
      kind: 'http',
      url: 'https://status.example.com/health?format=json',
    })
  })

  test('rejects precheck on non-cron triggers', () => {
    for (const type of ['webhook', 'composio'] as const) {
      expect(() =>
        parseTriggerPrecheck(type, { kind: 'http', url: 'https://example.com/feed' }),
      ).toThrow(AppError)
    }
  })

  test.each([
    'http://example.com/status',
    'file:///etc/passwd',
    'https://user:secret@example.com/status',
    'https://token@example.com/status',
    'https://localhost/status',
    'https://api.localhost/status',
    'https://printer.local/status',
    'https://service.monitoring.svc/status',
    'https://127.0.0.1/status',
    'https://10.0.0.5/status',
    'https://169.254.169.254/latest/meta-data/',
    'https://172.16.0.1/status',
    'https://192.168.1.10/status',
    'https://[::1]/status',
    'https://[::ffff:127.0.0.1]/status',
    'not-a-url',
    '',
  ])('rejects disallowed URL: %s', (url) => {
    expect(precheckUrlReason(url)).not.toBeNull()
    expect(() => parseTriggerPrecheck('cron', { kind: 'http', url })).toThrow(AppError)
  })

  test('rejects URLs longer than 2048 characters', () => {
    const tooLong = `https://example.com/${'a'.repeat(PRECHECK_MAX_URL_LENGTH)}`

    expect(precheckUrlReason(tooLong)).toContain('2048')
    expect(() => parseTriggerPrecheck('cron', { kind: 'http', url: tooLong })).toThrow(AppError)
  })

  test('rejects invalid shapes and unknown fields', () => {
    expect(() => parseTriggerPrecheck('cron', null)).toThrow(AppError)
    expect(() => parseTriggerPrecheck('cron', { kind: 'dns', url: 'https://example.com' })).toThrow(
      AppError,
    )
    expect(() =>
      parseTriggerPrecheck('cron', {
        kind: 'http',
        url: 'https://example.com',
        extra: true,
      }),
    ).toThrow(AppError)
  })
})

describe('fetchPrecheckHash runtime protections', () => {
  test('blocks DNS resolution to loopback or private IPs before sending any request', async () => {
    let requested = 0
    const fakeRequest = async () => {
      requested += 1

      return new Response('ok', { status: 200 })
    }

    for (const ip of ['127.0.0.1', '10.0.0.8', '169.254.169.254', '::1']) {
      await expect(
        fetchPrecheckHash('https://rebind.example.com/status', {
          lookup: async () => [{ address: ip, family: ip.includes(':') ? 6 : 4 }],
          request: fakeRequest,
        }),
      ).rejects.toBeInstanceOf(OutboundBlockedError)
    }

    // Even when global allowPrivateHosts is enabled, cron precheck still blocks private IPs.
    const previous = config.byos.outbound.allowPrivateHosts

    config.byos.outbound.allowPrivateHosts = true
    try {
      await expect(
        fetchPrecheckHash('https://rebind.example.com/status', {
          lookup: async () => [
            { address: '93.184.216.34', family: 4 },
            { address: '127.0.0.1', family: 4 },
          ],
          request: fakeRequest,
        }),
      ).rejects.toBeInstanceOf(OutboundBlockedError)
    } finally {
      config.byos.outbound.allowPrivateHosts = previous
    }

    expect(requested).toBe(0)
  })

  test('rejects 301 and 302 redirects without following them', async () => {
    let calls = 0

    for (const status of [301, 302, 307, 308]) {
      await expect(
        fetchPrecheckHash('https://status.example.com/redirect', {
          lookup: publicLookup,
          request: async () => {
            calls += 1

            return new Response(null, {
              status,
              headers: { location: 'https://169.254.169.254/latest' },
            })
          },
        }),
      ).rejects.toThrow(`redirect (${String(status)})`)
    }
    expect(calls).toBe(4)
  })

  test('rejects responses larger than 1 MiB via content-length or streaming', async () => {
    await expect(
      fetchPrecheckHash('https://status.example.com/large-header', {
        lookup: publicLookup,
        request: async () =>
          new Response('small', {
            status: 200,
            headers: { 'content-length': String(PRECHECK_MAX_BODY_BYTES + 1) },
          }),
      }),
    ).rejects.toThrow('1 MiB')

    let aborted = false
    const oversizedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(600 * 1024))
        controller.enqueue(new Uint8Array(600 * 1024))
        controller.close()
      },
    })

    await expect(
      fetchPrecheckHash('https://status.example.com/large-stream', {
        lookup: publicLookup,
        request: async (input: PinnedRequestInput) => {
          input.signal?.addEventListener('abort', () => {
            aborted = true
          })

          return new Response(oversizedStream, { status: 200 })
        },
      }),
    ).rejects.toThrow('1 MiB')
    expect(aborted).toBe(true)
  })

  test('accepts a response up to exactly 1 MiB and returns its SHA-256 digest', async () => {
    const payload = new Uint8Array(PRECHECK_MAX_BODY_BYTES).fill(65)
    const digest = await fetchPrecheckHash('https://status.example.com/exact', {
      lookup: publicLookup,
      request: async () => new Response(payload, { status: 200 }),
    })

    expect(digest).toBe(sha256(payload))
  })

  test('aborts and rejects when the request exceeds timeout', async () => {
    await expect(
      fetchPrecheckHash('https://status.example.com/slow-headers', {
        lookup: publicLookup,
        timeoutMs: 25,
        request: async (input: PinnedRequestInput) =>
          await new Promise<Response>((_resolve, reject) => {
            input.signal?.addEventListener('abort', () => {
              reject(new Error('aborted'))
            })
          }),
      }),
    ).rejects.toThrow('timed out')

    const stalledBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('partial'))
      },
    })

    await expect(
      fetchPrecheckHash('https://status.example.com/slow-body', {
        lookup: publicLookup,
        timeoutMs: 25,
        request: async () => new Response(stalledBody, { status: 200 }),
      }),
    ).rejects.toThrow('timed out')
  })

  test('sanitizes errors without leaking URLs, tokens or secrets', () => {
    const dirty = new Error(
      'Failed fetching https://user:pw@secret.example.com/hook?token=abc123\nAuthorization: Bearer super_secret_token api_key=xyz999',
    )
    const safe = sanitizePrecheckError(dirty)

    expect(safe).not.toContain('super_secret_token')
    expect(safe).not.toContain('abc123')
    expect(safe).not.toContain('xyz999')
    expect(safe).not.toContain('pw')
    expect(safe).not.toContain('\n')
  })
})

describe('runCronTriggerPrecheck orchestration', () => {
  test('skips executeTrigger and clears prior error when SHA-256 is unchanged', async () => {
    const body = '{"status":"operational"}'
    const hash = sha256(body)
    const now = new Date('2026-12-16T12:00:00.000Z')
    const trigger = makeCronTrigger({
      precheckState: {
        lastHash: hash,
        lastCheckedAt: new Date('2026-12-16T11:55:00.000Z'),
        lastStatus: 'error',
        lastError: 'Previous transient error',
      },
    })
    const writes: { filter: unknown; update: unknown }[] = []
    let executeCalls = 0

    const outcome = await runCronTriggerPrecheck(
      trigger,
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        lookup: publicLookup,
        request: async () => new Response(body, { status: 200 }),
        now: () => now,
        triggers: {
          updateOne: async (filter, update) => {
            writes.push({ filter, update })

            return { matchedCount: 1, modifiedCount: 1 } as never
          },
        },
      },
    )

    expect(outcome).toEqual({ status: 'unchanged', hash })
    expect(executeCalls).toBe(0)
    expect(writes).toHaveLength(1)
    expect(writes[0]?.update).toEqual({
      $set: {
        lastFiredAt: now,
        'precheckState.lastCheckedAt': now,
        'precheckState.lastStatus': 'unchanged',
      },
      $unset: { 'precheckState.lastError': '' },
    })
  })

  test('dispatches executeTrigger and saves new lastHash once accepted when SHA-256 changes', async () => {
    const body = '{"status":"degraded"}'
    const nextHash = sha256(body)
    const now = new Date('2026-12-16T12:05:00.000Z')
    const trigger = makeCronTrigger({
      precheckState: {
        lastHash: sha256('{"status":"operational"}'),
        lastCheckedAt: new Date('2026-12-16T12:00:00.000Z'),
        lastStatus: 'unchanged',
      },
    })
    const writes: { filter: unknown; update: unknown }[] = []
    let executeCalls = 0

    const outcome = await runCronTriggerPrecheck(
      trigger,
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        lookup: publicLookup,
        request: async () => new Response(body, { status: 200 }),
        now: () => now,
        triggers: {
          updateOne: async (filter, update) => {
            writes.push({ filter, update })

            return { matchedCount: 1, modifiedCount: 1 } as never
          },
        },
      },
    )

    expect(outcome).toEqual({ status: 'changed', hash: nextHash })
    expect(executeCalls).toBe(1)
    expect(writes).toHaveLength(2)
    expect(writes[0]?.update).toEqual({ $set: { lastFiredAt: now } })
    expect(writes[1]?.update).toEqual({
      $set: {
        'precheckState.lastHash': nextHash,
        'precheckState.lastCheckedAt': now,
        'precheckState.lastStatus': 'changed',
      },
      $unset: { 'precheckState.lastError': '' },
    })
  })

  test('does not save new lastHash when dispatch fails before acceptance', async () => {
    const body = '{"status":"outage"}'
    const trigger = makeCronTrigger({
      precheckState: {
        lastHash: sha256('{"status":"operational"}'),
        lastCheckedAt: new Date('2026-12-16T12:00:00.000Z'),
        lastStatus: 'unchanged',
      },
    })
    const writes: { filter: unknown; update: unknown }[] = []

    await expect(
      runCronTriggerPrecheck(
        trigger,
        async () => {
          throw new Error('target session unavailable')
        },
        {
          lookup: publicLookup,
          request: async () => new Response(body, { status: 200 }),
          triggers: {
            updateOne: async (filter, update) => {
              writes.push({ filter, update })

              return { matchedCount: 1, modifiedCount: 1 } as never
            },
          },
        },
      ),
    ).rejects.toThrow('target session unavailable')

    expect(writes).toHaveLength(1)
    expect(JSON.stringify(writes)).not.toContain('precheckState.lastHash')
  })

  test('records sanitized error state and skips executeTrigger on non-2xx HTTP status', async () => {
    const now = new Date('2026-12-16T12:10:00.000Z')
    const trigger = makeCronTrigger()
    const writes: { filter: unknown; update: unknown }[] = []
    let executeCalls = 0

    const outcome = await runCronTriggerPrecheck(
      trigger,
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        lookup: publicLookup,
        request: async () => new Response('upstream failure', { status: 503 }),
        now: () => now,
        triggers: {
          updateOne: async (filter, update) => {
            writes.push({ filter, update })

            return { matchedCount: 1, modifiedCount: 1 } as never
          },
        },
      },
    )

    expect(outcome).toEqual({ status: 'error', error: 'Precheck returned HTTP 503' })
    expect(executeCalls).toBe(0)
    expect(writes).toHaveLength(1)
    expect(writes[0]?.update).toEqual({
      $set: {
        lastFiredAt: now,
        'precheckState.lastCheckedAt': now,
        'precheckState.lastStatus': 'error',
        'precheckState.lastError': 'Precheck returned HTTP 503',
      },
    })
  })

  test('evaluateTriggerPrecheck treats first execution without lastHash as changed', async () => {
    const body = 'hello world'
    const outcome = await evaluateTriggerPrecheck(
      { kind: 'http', url: 'https://status.example.com/first' },
      undefined,
      {
        lookup: publicLookup,
        request: async () => new Response(body, { status: 200 }),
      },
    )

    expect(outcome).toEqual({ status: 'changed', hash: sha256(body) })
  })
})
