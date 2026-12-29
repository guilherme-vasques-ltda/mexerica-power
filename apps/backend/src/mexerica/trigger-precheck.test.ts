import { createHash } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { serializeTrigger } from '@/lib/agent/trigger-service/shared'
import { AppError } from '@/lib/errors'
import { OutboundBlockedError } from '@/lib/net/safe-outbound'

import {
  PRECHECK_LEASE_MS,
  PRECHECK_MAX_BODY_BYTES,
  PRECHECK_MAX_URL_LENGTH,
  evaluateTriggerPrecheck,
  fetchPrecheckHash,
  parseTriggerPrecheck,
  precheckUrlReason,
  redactPrecheckForHistory,
  runCronTriggerPrecheck,
  sanitizePrecheckError,
} from './trigger-precheck'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { HostLookup, PinnedRequestInput } from '@/lib/net/safe-outbound'

const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const publicLookup: HostLookup = () => Promise.resolve([{ address: '93.184.216.34', family: 4 }])
const allowAuthorized = () => Promise.resolve({ target: { sessionId: 'session-1' } })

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

function cloneTrigger(trigger: AgentTrigger): AgentTrigger {
  return {
    ...trigger,
    ...(trigger._id ? { _id: new ObjectId(trigger._id.toHexString()) } : {}),
    ...(trigger.precheck ? { precheck: { ...trigger.precheck } } : {}),
    ...(trigger.precheckState
      ? {
          precheckState: {
            ...trigger.precheckState,
            ...(trigger.precheckState.confirmation
              ? { confirmation: { ...trigger.precheckState.confirmation } }
              : {}),
            ...(trigger.precheckState.inFlight
              ? { inFlight: { ...trigger.precheckState.inFlight } }
              : {}),
          },
        }
      : {}),
  }
}

/** Minimal atomic in-memory trigger store enforcing claim filters used by runCronTriggerPrecheck. */
function createInMemoryTriggerStore(initial: AgentTrigger) {
  let doc: AgentTrigger = cloneTrigger(initial)
  const writes: { filter: Record<string, unknown>; update: Record<string, unknown> }[] = []

  const getPath = (obj: Record<string, unknown>, path: string): unknown =>
    path.split('.').reduce<unknown>((acc, key) => {
      if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key]

      return undefined
    }, obj)

  const setPath = (obj: Record<string, unknown>, path: string, value: unknown) => {
    const parts = path.split('.')
    let cursor = obj

    for (let i = 0; i < parts.length - 1; i += 1) {
      const key = parts[i]!

      if (!cursor[key] || typeof cursor[key] !== 'object') cursor[key] = {}
      cursor = cursor[key] as Record<string, unknown>
    }
    cursor[parts.at(-1)!] = value
  }

  const unsetPath = (obj: Record<string, unknown>, path: string) => {
    const parts = path.split('.')
    let cursor: unknown = obj

    for (let i = 0; i < parts.length - 1; i += 1) {
      if (!cursor || typeof cursor !== 'object') return
      cursor = (cursor as Record<string, unknown>)[parts[i]!]
    }
    if (cursor && typeof cursor === 'object') {
      Reflect.deleteProperty(cursor as Record<string, unknown>, parts.at(-1)!)
    }
  }

  const matchesClause = (
    target: Record<string, unknown>,
    clause: Record<string, unknown>,
  ): boolean =>
    Object.entries(clause).every(([key, expected]) => {
      if (key === '$and') {
        return (expected as Record<string, unknown>[]).every((sub) => matchesClause(target, sub))
      }
      if (key === '$or') {
        return (expected as Record<string, unknown>[]).some((sub) => matchesClause(target, sub))
      }
      const actual = getPath(target, key)

      if (
        expected &&
        typeof expected === 'object' &&
        !(expected instanceof Date) &&
        !(expected instanceof ObjectId)
      ) {
        const ops = expected as Record<string, unknown>

        if ('$exists' in ops) return Boolean(ops.$exists) === (actual !== undefined)
        if ('$gt' in ops)
          return actual instanceof Date && actual.getTime() > (ops.$gt as Date).getTime()
        if ('$lte' in ops)
          return actual instanceof Date && actual.getTime() <= (ops.$lte as Date).getTime()
      }
      if (expected instanceof ObjectId) {
        return actual instanceof ObjectId && actual.equals(expected)
      }

      return actual === expected
    })

  return {
    get doc() {
      return doc
    },
    set doc(next: AgentTrigger) {
      doc = next
    },
    writes,
    collection: {
      updateOne: (filter: Record<string, unknown>, update: Record<string, unknown>) => {
        writes.push({ filter, update })
        if (!matchesClause(doc as unknown as Record<string, unknown>, filter)) {
          return Promise.resolve({ matchedCount: 0, modifiedCount: 0 }) as never
        }
        const $set = (update.$set ?? {}) as Record<string, unknown>
        const $unset = (update.$unset ?? {}) as Record<string, unknown>

        for (const [key, value] of Object.entries($set)) {
          setPath(doc as unknown as Record<string, unknown>, key, value)
        }
        for (const key of Object.keys($unset)) {
          unsetPath(doc as unknown as Record<string, unknown>, key)
        }

        return Promise.resolve({ matchedCount: 1, modifiedCount: 1 }) as never
      },
    },
  }
}

describe('precheck URL and config validation', () => {
  test('accepts valid public https URLs on default or explicit port 443 for cron triggers', () => {
    expect(
      parseTriggerPrecheck('cron', {
        kind: 'http',
        url: 'https://status.example.com/health?format=json',
      }),
    ).toEqual({
      kind: 'http',
      url: 'https://status.example.com/health?format=json',
    })
    expect(
      parseTriggerPrecheck('cron', {
        kind: 'http',
        url: 'https://status.example.com:443/health',
      }),
    ).toEqual({
      kind: 'http',
      url: 'https://status.example.com/health',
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
    'https://example.com:8443/status',
    'https://example.com:9200/status',
    'https://example.com:80/status',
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
    'https://[::127.0.0.1]/status',
    'https://[::ffff:127.0.0.1]/status',
    'https://[3fff::1]/status',
    'https://[5f00::1]/status',
    'https://[2001:2::1]/status',
    'https://[fec0::1]/status',
    'https://[4000::1]/status',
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

  test('redacts precheck down to origin only (no path, short secrets, query or fragment) for trigger history', () => {
    expect(
      redactPrecheckForHistory({
        kind: 'http',
        url: 'https://status.example.com/v1/short-secret/a1b2/health?token=secret#frag',
      }),
    ).toEqual({
      kind: 'http',
      origin: 'https://status.example.com',
    })
  })
})

describe('fetchPrecheckHash runtime protections', () => {
  test('blocks DNS resolution to private, loopback or IANA special-purpose IPv6 before any HTTP call', async () => {
    let requested = 0
    const fakeRequest = () => {
      requested += 1

      return Promise.resolve(new Response('ok', { status: 200 }))
    }

    for (const ip of [
      '127.0.0.1',
      '10.0.0.8',
      '169.254.169.254',
      '::1',
      '::127.0.0.1',
      '3fff::1',
      '5f00::1',
      '2001:2::1',
      '4000::1',
    ]) {
      await expect(
        fetchPrecheckHash('https://rebind.example.com/status', {
          lookup: () => Promise.resolve([{ address: ip, family: ip.includes(':') ? 6 : 4 }]),
          request: fakeRequest,
        }),
      ).rejects.toBeInstanceOf(OutboundBlockedError)
    }

    const previous = config.byos.outbound.allowPrivateHosts

    config.byos.outbound.allowPrivateHosts = true
    try {
      await expect(
        fetchPrecheckHash('https://rebind.example.com/status', {
          lookup: () =>
            Promise.resolve([
              { address: '93.184.216.34', family: 4 },
              { address: '127.0.0.1', family: 4 },
            ]),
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
          request: () => {
            calls += 1

            return Promise.resolve(
              new Response(null, {
                status,
                headers: { location: 'https://169.254.169.254/latest' },
              }),
            )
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
        request: () =>
          Promise.resolve(
            new Response('small', {
              status: 200,
              headers: { 'content-length': String(PRECHECK_MAX_BODY_BYTES + 1) },
            }),
          ),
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
        request: (input: PinnedRequestInput) => {
          input.signal?.addEventListener('abort', () => {
            aborted = true
          })

          return Promise.resolve(new Response(oversizedStream, { status: 200 }))
        },
      }),
    ).rejects.toThrow('1 MiB')
    expect(aborted).toBe(true)
  })

  test('accepts a response up to exactly 1 MiB and returns its SHA-256 digest', async () => {
    const payload = new Uint8Array(PRECHECK_MAX_BODY_BYTES).fill(65)
    const digest = await fetchPrecheckHash('https://status.example.com/exact', {
      lookup: publicLookup,
      request: () => Promise.resolve(new Response(payload, { status: 200 })),
    })

    expect(digest).toBe(sha256(payload))
  })

  test('enforces the single deadline across DNS lookup, headers, and body stream without opening a socket after DNS timeout', async () => {
    let httpStarted = 0

    await expect(
      fetchPrecheckHash('https://slow-dns.example.com/status', {
        timeoutMs: 25,
        lookup: () => new Promise(() => {}),
        request: () => {
          httpStarted += 1

          return Promise.resolve(new Response('ok', { status: 200 }))
        },
      }),
    ).rejects.toThrow('timed out')
    expect(httpStarted).toBe(0)

    await expect(
      fetchPrecheckHash('https://status.example.com/slow-headers', {
        lookup: publicLookup,
        timeoutMs: 25,
        request: (input: PinnedRequestInput) =>
          new Promise<Response>((_resolve, reject) => {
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
        request: () => Promise.resolve(new Response(stalledBody, { status: 200 })),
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

describe('runCronTriggerPrecheck orchestration, authorization and concurrency', () => {
  test('aborts before any DNS or HTTP request when execution authorization fails', async () => {
    let lookupCalls = 0
    let requestCalls = 0
    let dispatchCalls = 0
    const trigger = makeCronTrigger()

    await expect(
      runCronTriggerPrecheck(
        trigger,
        async (onAccepted) => {
          dispatchCalls += 1
          await onAccepted()
        },
        {
          authorize: () =>
            Promise.reject(
              new AppError(409, 'trigger_execution_principal_invalid', 'Owner removed'),
            ),
          lookup: () => {
            lookupCalls += 1

            return Promise.resolve([{ address: '93.184.216.34', family: 4 }])
          },
          request: () => {
            requestCalls += 1

            return Promise.resolve(new Response('ok', { status: 200 }))
          },
        },
      ),
    ).rejects.toMatchObject({ code: 'trigger_execution_principal_invalid' })

    expect(lookupCalls).toBe(0)
    expect(requestCalls).toBe(0)
    expect(dispatchCalls).toBe(0)
  })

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
    const store = createInMemoryTriggerStore(trigger)
    let executeCalls = 0

    const outcome = await runCronTriggerPrecheck(
      trigger,
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => now,
        triggers: store.collection,
      },
    )

    expect(outcome).toEqual({ status: 'unchanged', hash })
    expect(executeCalls).toBe(0)
    expect(store.doc.precheckState).toEqual({
      lastHash: hash,
      lastCheckedAt: now,
      lastStatus: 'unchanged',
    })
  })

  test('allows only one concurrent worker to dispatch the same detected change via atomic lease', async () => {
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
    const store = createInMemoryTriggerStore(trigger)
    let executeCalls = 0
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const worker1 = runCronTriggerPrecheck(
      cloneTrigger(trigger),
      async (onAccepted) => {
        executeCalls += 1
        await firstGate
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => now,
        triggers: store.collection,
      },
    )

    // Give worker1 a tick to acquire the lease before worker2 finishes its check.
    await new Promise((resolve) => setTimeout(resolve, 10))

    const worker2Outcome = await runCronTriggerPrecheck(
      cloneTrigger(trigger),
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => now,
        triggers: store.collection,
      },
    )

    expect(worker2Outcome).toEqual({ status: 'skipped', hash: nextHash })
    releaseFirst()
    expect(await worker1).toEqual({ status: 'changed', hash: nextHash })
    expect(executeCalls).toBe(1)
    expect(store.doc.precheckState).toEqual({
      lastHash: nextHash,
      lastCheckedAt: now,
      lastStatus: 'changed',
    })
  })

  test('does not dispatch when trigger configRevision changed concurrently while precheck ran', async () => {
    const body = '{"status":"changed"}'
    const now = new Date('2026-12-16T12:06:00.000Z')
    const trigger = makeCronTrigger({ configRevision: 2 })
    const store = createInMemoryTriggerStore(trigger)
    let executeCalls = 0

    const outcome = await runCronTriggerPrecheck(
      trigger,
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => {
          // Simulate an edit bumping configRevision while the HTTP GET was in flight.
          store.doc.configRevision = 3

          return Promise.resolve(new Response(body, { status: 200 }))
        },
        now: () => now,
        triggers: store.collection,
      },
    )

    expect(outcome).toEqual({ status: 'skipped', hash: sha256(body) })
    expect(executeCalls).toBe(0)
    expect(store.doc.precheckState).toBeUndefined()
  })

  test('parallel rename during fireTrigger still commits lastHash and never fires the same hash twice', async () => {
    const body = '{"status":"incident-42"}'
    const nextHash = sha256(body)
    const t0 = new Date('2026-12-16T12:06:30.000Z')
    const tAfterLease = new Date('2026-12-16T12:08:30.000Z')
    const trigger = makeCronTrigger({
      configRevision: 2,
      precheckRevision: 1,
      precheckState: {
        lastHash: sha256('{"status":"ok"}'),
        lastCheckedAt: new Date('2026-12-16T12:00:00.000Z'),
        lastStatus: 'unchanged',
      },
    })
    const store = createInMemoryTriggerStore(trigger)
    let executeCalls = 0

    const firstOutcome = await runCronTriggerPrecheck(
      cloneTrigger(trigger),
      async (onAccepted) => {
        executeCalls += 1
        // Unrelated rename bumps configRevision while fireTrigger is in flight, leaving precheckRevision at 1.
        store.doc.name = 'Status watcher (renamed)'
        store.doc.configRevision = 3
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => t0,
        triggers: store.collection,
      },
    )

    expect(firstOutcome).toEqual({ status: 'changed', hash: nextHash })
    expect(executeCalls).toBe(1)
    expect(store.doc.precheckState).toEqual({
      lastHash: nextHash,
      lastCheckedAt: t0,
      lastStatus: 'changed',
    })

    // Next cron tick well after the lease window sees unchanged and never fires again.
    const secondOutcome = await runCronTriggerPrecheck(
      cloneTrigger(store.doc),
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => tAfterLease,
        triggers: store.collection,
      },
    )

    expect(secondOutcome).toEqual({ status: 'unchanged', hash: nextHash })
    expect(executeCalls).toBe(1)
  })

  test('parallel precheck URL edit during fireTrigger prevents old precheck hash from overwriting new precheck state', async () => {
    const body = '{"status":"old-endpoint"}'
    const now = new Date('2026-12-16T12:06:45.000Z')
    const trigger = makeCronTrigger({ configRevision: 2, precheckRevision: 1 })
    const store = createInMemoryTriggerStore(trigger)

    await runCronTriggerPrecheck(
      cloneTrigger(trigger),
      async (onAccepted) => {
        // User changed precheck URL concurrently: bumps precheckRevision and clears precheckState.
        store.doc.configRevision = 3
        store.doc.precheckRevision = 2
        store.doc.precheck = { kind: 'http', url: 'https://status.example.com/v2' }
        delete store.doc.precheckState
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => now,
        triggers: store.collection,
      },
    )

    expect(store.doc.precheckState).toBeUndefined()
  })

  test('reuses the same idempotent deliveryKey after lease expiry (>60s) and tolerates late worker completion or failure', async () => {
    const body = '{"status":"degraded"}'
    const nextHash = sha256(body)
    const oldHash = sha256('{"status":"ok"}')
    const t0 = new Date('2026-12-16T12:00:00.000Z')
    const tExpired = new Date(t0.getTime() + PRECHECK_LEASE_MS + 5_000)
    const trigger = makeCronTrigger({
      configRevision: 2,
      precheckRevision: 1,
      precheckState: {
        lastHash: oldHash,
        lastCheckedAt: new Date('2026-12-16T11:55:00.000Z'),
        lastStatus: 'unchanged',
      },
    })
    const store = createInMemoryTriggerStore(trigger)
    const deliveredKeys: string[] = []
    let releaseWorker1!: () => void
    const worker1Gate = new Promise<void>((resolve) => {
      releaseWorker1 = resolve
    })

    // Worker 1 acquires the lease at t0 and stalls past the 60s lease window.
    const worker1 = runCronTriggerPrecheck(
      cloneTrigger(trigger),
      async (onAccepted, deliveryKey) => {
        deliveredKeys.push(deliveryKey)
        await worker1Gate
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => t0,
        triggers: store.collection,
      },
    )

    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(deliveredKeys).toHaveLength(1)
    const firstKey = deliveredKeys[0]!

    // Worker 2 ticks after lease expiry (>60s) for the same hash: must reuse the exact same deliveryKey.
    const worker2Outcome = await runCronTriggerPrecheck(
      cloneTrigger(store.doc),
      async (onAccepted, deliveryKey) => {
        deliveredKeys.push(deliveryKey)
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => tExpired,
        triggers: store.collection,
      },
    )

    expect(worker2Outcome).toEqual({ status: 'changed', hash: nextHash })
    expect(deliveredKeys).toEqual([firstKey, firstKey])
    expect(store.doc.precheckState).toEqual({
      lastHash: nextHash,
      lastCheckedAt: tExpired,
      lastStatus: 'changed',
    })

    // Worker 1 finally settles late: does not throw or corrupt the committed state.
    releaseWorker1()
    expect(await worker1).toEqual({ status: 'changed', hash: nextHash })
    expect(store.doc.precheckState).toEqual({
      lastHash: nextHash,
      lastCheckedAt: tExpired,
      lastStatus: 'changed',
    })
  })

  test('late pre-acceptance failure of an expired worker does not clear the reclaiming worker lease', async () => {
    const body = '{"status":"outage-2"}'
    const nextHash = sha256(body)
    const t0 = new Date('2026-12-16T12:10:00.000Z')
    const tExpired = new Date(t0.getTime() + PRECHECK_LEASE_MS + 5_000)
    const trigger = makeCronTrigger({ configRevision: 1, precheckRevision: 1 })
    const store = createInMemoryTriggerStore(trigger)
    let failWorker1!: (err: Error) => void
    const worker1Gate = new Promise<void>((_resolve, reject) => {
      failWorker1 = reject
    })
    let releaseWorker2!: () => void
    const worker2Gate = new Promise<void>((resolve) => {
      releaseWorker2 = resolve
    })
    const keys: string[] = []

    const worker1 = runCronTriggerPrecheck(
      cloneTrigger(trigger),
      async (_onAccepted, deliveryKey) => {
        keys.push(deliveryKey)
        await worker1Gate
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => t0,
        triggers: store.collection,
      },
    )

    await new Promise((resolve) => setTimeout(resolve, 10))

    const worker2 = runCronTriggerPrecheck(
      cloneTrigger(store.doc),
      async (onAccepted, deliveryKey) => {
        keys.push(deliveryKey)
        await worker2Gate
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => tExpired,
        triggers: store.collection,
      },
    )

    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])

    // Worker 1 fails late after Worker 2 already holds the reclaimed lease: Worker 2's lease stays intact.
    failWorker1(new Error('worker 1 timed out'))
    await expect(worker1).rejects.toThrow('worker 1 timed out')
    expect(store.doc.precheckState?.inFlight?.deliveryKey).toBe(keys[0])

    releaseWorker2()
    expect(await worker2).toEqual({ status: 'changed', hash: nextHash })
    expect(store.doc.precheckState?.lastHash).toBe(nextHash)
    expect(store.doc.precheckState?.inFlight).toBeUndefined()
  })

  test('releases the lease and preserves previous lastHash when dispatch fails before acceptance', async () => {
    const body = '{"status":"outage"}'
    const oldHash = sha256('{"status":"operational"}')
    const now = new Date('2026-12-16T12:07:00.000Z')
    const trigger = makeCronTrigger({
      precheckState: {
        lastHash: oldHash,
        lastCheckedAt: new Date('2026-12-16T12:00:00.000Z'),
        lastStatus: 'unchanged',
      },
    })
    const store = createInMemoryTriggerStore(trigger)

    const firstKeys: string[] = []

    await expect(
      runCronTriggerPrecheck(
        trigger,
        (_onAccepted, deliveryKey) => {
          firstKeys.push(deliveryKey)

          return Promise.reject(new Error('target session unavailable'))
        },
        {
          authorize: allowAuthorized,
          lookup: publicLookup,
          request: () => Promise.resolve(new Response(body, { status: 200 })),
          now: () => now,
          triggers: store.collection,
        },
      ),
    ).rejects.toThrow('target session unavailable')

    expect(store.doc.precheckState?.lastHash).toBe(oldHash)
    expect(store.doc.precheckState?.inFlight?.deliveryKey).toBe(firstKeys[0])
    expect(store.doc.precheckState?.inFlight?.hash).toBe(sha256(body))
    expect(store.doc.precheckState?.inFlight?.expiresAt.getTime()).toBe(0)

    // Because active lease ownership was released while preserving deliveryKey/hash,
    // the next tick retries cleanly with the exact same deliveryKey.
    let retryDispatched = 0
    let retryKey: string | undefined
    const retryOutcome = await runCronTriggerPrecheck(
      cloneTrigger(store.doc),
      async (onAccepted, deliveryKey) => {
        retryDispatched += 1
        retryKey = deliveryKey
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => now,
        triggers: store.collection,
      },
    )

    expect(retryOutcome).toEqual({ status: 'changed', hash: sha256(body) })
    expect(retryDispatched).toBe(1)
    expect(retryKey).toBe(firstKeys[0])
    expect(store.doc.precheckState?.lastHash).toBe(sha256(body))
    expect(store.doc.precheckState?.inFlight).toBeUndefined()
  })

  test('reclaiming worker failing pre-acceptance preserves deliveryKey for worker 3 and for late worker 1 acceptance', async () => {
    const body = '{"status":"outage-3"}'
    const nextHash = sha256(body)
    const oldHash = sha256('{"status":"ok"}')
    const t0 = new Date('2026-12-16T12:20:00.000Z')
    const tExpired = new Date(t0.getTime() + PRECHECK_LEASE_MS + 5_000)
    const tLater = new Date(tExpired.getTime() + 1_000)

    // Case A: worker 1 stalls >60s -> worker 2 reclaims same deliveryKey and fails pre-accept -> worker 3 reuses same deliveryKey.
    const storeA = createInMemoryTriggerStore(
      makeCronTrigger({
        configRevision: 1,
        precheckRevision: 1,
        precheckState: { lastHash: oldHash, lastCheckedAt: t0, lastStatus: 'unchanged' },
      }),
    )
    const keysA: string[] = []
    let releaseWorker1A!: () => void
    const gate1A = new Promise<void>((resolve) => {
      releaseWorker1A = resolve
    })

    const worker1A = runCronTriggerPrecheck(
      cloneTrigger(storeA.doc),
      async (onAccepted, deliveryKey) => {
        keysA.push(deliveryKey)
        await gate1A
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => t0,
        triggers: storeA.collection,
      },
    )

    await new Promise((resolve) => setTimeout(resolve, 10))
    await expect(
      runCronTriggerPrecheck(
        cloneTrigger(storeA.doc),
        (_onAccepted, deliveryKey) => {
          keysA.push(deliveryKey)

          return Promise.reject(new Error('worker 2 dispatch failed'))
        },
        {
          authorize: allowAuthorized,
          lookup: publicLookup,
          request: () => Promise.resolve(new Response(body, { status: 200 })),
          now: () => tExpired,
          triggers: storeA.collection,
        },
      ),
    ).rejects.toThrow('worker 2 dispatch failed')

    expect(storeA.doc.precheckState?.inFlight?.deliveryKey).toBe(keysA[0])
    expect(storeA.doc.precheckState?.inFlight?.expiresAt.getTime()).toBe(0)

    const worker3A = await runCronTriggerPrecheck(
      cloneTrigger(storeA.doc),
      async (onAccepted, deliveryKey) => {
        keysA.push(deliveryKey)
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => tLater,
        triggers: storeA.collection,
      },
    )

    expect(worker3A).toEqual({ status: 'changed', hash: nextHash })
    expect(keysA).toEqual([keysA[0]!, keysA[0]!, keysA[0]!])
    expect(storeA.doc.precheckState?.lastHash).toBe(nextHash)
    expect(storeA.doc.precheckState?.inFlight).toBeUndefined()
    releaseWorker1A()
    await worker1A

    // Case B: worker 1 stalls >60s -> worker 2 reclaims and fails pre-accept -> worker 1 accepts late
    // -> commits lastHash so worker 3 sees unchanged and never refires.
    const storeB = createInMemoryTriggerStore(
      makeCronTrigger({
        configRevision: 1,
        precheckRevision: 1,
        precheckState: { lastHash: oldHash, lastCheckedAt: t0, lastStatus: 'unchanged' },
      }),
    )
    let releaseWorker1B!: () => void
    const gate1B = new Promise<void>((resolve) => {
      releaseWorker1B = resolve
    })
    const keysB: string[] = []

    const worker1B = runCronTriggerPrecheck(
      cloneTrigger(storeB.doc),
      async (onAccepted, deliveryKey) => {
        keysB.push(deliveryKey)
        await gate1B
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => t0,
        triggers: storeB.collection,
      },
    )

    await new Promise((resolve) => setTimeout(resolve, 10))
    await expect(
      runCronTriggerPrecheck(
        cloneTrigger(storeB.doc),
        (_onAccepted, deliveryKey) => {
          keysB.push(deliveryKey)

          return Promise.reject(new Error('worker 2 failed'))
        },
        {
          authorize: allowAuthorized,
          lookup: publicLookup,
          request: () => Promise.resolve(new Response(body, { status: 200 })),
          now: () => tExpired,
          triggers: storeB.collection,
        },
      ),
    ).rejects.toThrow('worker 2 failed')

    expect(keysB[1]).toBe(keysB[0])
    releaseWorker1B()
    expect(await worker1B).toEqual({ status: 'changed', hash: nextHash })
    expect(storeB.doc.precheckState?.lastHash).toBe(nextHash)
    expect(storeB.doc.precheckState?.inFlight).toBeUndefined()

    let worker3Dispatched = 0
    const worker3B = await runCronTriggerPrecheck(
      cloneTrigger(storeB.doc),
      async (onAccepted) => {
        worker3Dispatched += 1
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
        now: () => tLater,
        triggers: storeB.collection,
      },
    )

    expect(worker3B).toEqual({ status: 'unchanged', hash: nextHash })
    expect(worker3Dispatched).toBe(0)
  })

  test('records sanitized error state and skips executeTrigger on non-2xx HTTP status', async () => {
    const now = new Date('2026-12-16T12:10:00.000Z')
    const trigger = makeCronTrigger()
    const store = createInMemoryTriggerStore(trigger)
    let executeCalls = 0

    const outcome = await runCronTriggerPrecheck(
      trigger,
      async (onAccepted) => {
        executeCalls += 1
        await onAccepted()
      },
      {
        authorize: allowAuthorized,
        lookup: publicLookup,
        request: () => Promise.resolve(new Response('upstream failure', { status: 503 })),
        now: () => now,
        triggers: store.collection,
      },
    )

    expect(outcome).toEqual({ status: 'error', error: 'Precheck returned HTTP 503' })
    expect(executeCalls).toBe(0)
    expect(store.doc.precheckState).toEqual({
      lastCheckedAt: now,
      lastStatus: 'error',
      lastError: 'Precheck returned HTTP 503',
    })
  })

  test('evaluateTriggerPrecheck treats first execution without lastHash as changed', async () => {
    const body = 'hello world'
    const outcome = await evaluateTriggerPrecheck(
      { kind: 'http', url: 'https://status.example.com/first' },
      undefined,
      {
        lookup: publicLookup,
        request: () => Promise.resolve(new Response(body, { status: 200 })),
      },
    )

    expect(outcome).toEqual({ status: 'changed', hash: sha256(body) })
  })

  test('serializeTrigger omits internal precheckState.inFlight lease', () => {
    const checkedAt = new Date('2026-12-16T12:15:00.000Z')
    const trigger = makeCronTrigger({
      precheckState: {
        lastHash: sha256('prev'),
        lastCheckedAt: checkedAt,
        lastStatus: 'changed',
        inFlight: {
          token: 'secret-lease-token',
          hash: sha256('next'),
          deliveryKey: 'precheck:lease-1',
          expiresAt: new Date('2026-12-16T12:16:00.000Z'),
        },
      },
    })

    const serialized = serializeTrigger(trigger)

    expect(serialized.precheckState).toEqual({
      lastHash: sha256('prev'),
      lastCheckedAt: checkedAt,
      lastStatus: 'changed',
    })
    expect('inFlight' in (serialized.precheckState ?? {})).toBe(false)
  })

  test('serializeTrigger redacts precheck.url to origin by default and exposes full URL only when authorized', () => {
    const trigger = makeCronTrigger({
      precheck: {
        kind: 'http',
        url: 'https://status.example.com/secret-path?api_key=leak-me',
      },
    })

    const redacted = serializeTrigger(trigger)

    expect(redacted.precheck).toEqual({ kind: 'http', origin: 'https://status.example.com' })
    expect(JSON.stringify(redacted)).not.toContain('leak-me')
    expect(JSON.stringify(redacted)).not.toContain('secret-path')

    const forManager = serializeTrigger(trigger, { exposePrecheckUrl: true })

    expect(forManager.precheck).toEqual({
      kind: 'http',
      url: 'https://status.example.com/secret-path?api_key=leak-me',
    })

    const onCreate = serializeTrigger(trigger, true)

    expect(onCreate.precheck).toEqual({
      kind: 'http',
      url: 'https://status.example.com/secret-path?api_key=leak-me',
    })
  })
})

describe('confirmed changes in a public JSON field', () => {
  function confirmationFixture() {
    const trigger = makeCronTrigger()

    trigger.precheck!.confirmJsonField = 'due'
    const store = createInMemoryTriggerStore(trigger)
    const start = new Date('2026-12-16T12:00:00Z').getTime()
    const interval = 300_000
    const deliveries: string[] = []
    let requests = 0
    const read = (
      job: number,
      body: string,
      options?: {
        scheduled?: number
        onRead?: () => void
        authorize?: () => Promise<unknown>
        status?: number
        failDispatch?: boolean
      },
    ) =>
      runCronTriggerPrecheck(
        cloneTrigger(store.doc),
        async (onAccepted, key) => {
          deliveries.push(key)
          if (options?.failDispatch) throw new Error('Dispatch failed')
          await onAccepted()
        },
        {
          authorize: options?.authorize ?? allowAuthorized,
          lookup: publicLookup,
          request: () => {
            requests++
            options?.onRead?.()

            return Promise.resolve(new Response(body, { status: options?.status ?? 200 }))
          },
          scheduledFor: new Date(start + (options?.scheduled ?? job) * interval),
          sourceMillis: start + job * interval,
          now: () => new Date(start + (options?.scheduled ?? job) * interval + 1000),
          triggers: store.collection,
        },
      )

    return { store, read, deliveries, requests: () => requests }
  }

  test('10 → 15 → 10 ignores appearance and never dispatches', async () => {
    const { read, deliveries, requests, store } = confirmationFixture()

    expect((await read(0, '{"due":10,"footer":"one"}')).status).toBe('unchanged')
    expect((await read(1, '{"footer":"two","due":10}')).status).toBe('unchanged')
    expect((await read(2, '{"due":15}')).status).toBe('pending')
    expect((await read(3, '{"due":10}')).status).toBe('unchanged')
    expect(store.doc.precheckState?.confirmation?.candidate).toBeUndefined()
    expect(requests()).toBe(4)
    expect(deliveries).toEqual([])
  })

  test('10 → 15 → 15 dispatches once at a distinct time even with concurrent or replayed jobs', async () => {
    const { read, deliveries, requests, store } = confirmationFixture()

    expect((await read(0, '{"due":10}')).status).toBe('unchanged')
    expect((await read(1, '{"due":15}')).status).toBe('pending')
    expect((await read(1, '{"due":15}', { scheduled: 2 })).status).toBe('skipped')
    expect(requests()).toBe(2)
    const outcomes = await Promise.all([
      read(2, '{"due":15}'),
      read(2, '{"due":15,"footer":"new"}'),
    ])

    expect(outcomes.map(({ status }) => status).sort((a, b) => a.localeCompare(b))).toEqual([
      'changed',
      'skipped',
    ])
    expect((await read(3, '{"due":15}')).status).toBe('unchanged')
    expect(deliveries).toHaveLength(1)

    const serialized = serializeTrigger(store.doc, { exposePrecheckUrl: true })

    expect(serialized).toMatchObject({ precheck: { confirmJsonField: 'due' } })
    expect(serialized.precheckState).not.toHaveProperty('lastHash')
    expect(serialized.precheckState).not.toHaveProperty('confirmation')
  })

  test.each([
    ['field missing', '{"footer":"private text"}', 200],
    ['malformed JSON', '{"due":15,"footer":private text}', 200],
    ['empty', '', 200],
    ['complex value', '{"due":{"private":"text"}}', 200],
    ['partial response', '{"due":15}', 206],
    ['HTTP error', '{"due":15}', 503],
  ] as const)(
    '%s invalidates a candidate without retaining body text',
    async (_name, body, status) => {
      const { read, deliveries, store } = confirmationFixture()

      await read(0, '{"due":10}')
      await read(1, '{"due":15}')
      expect((await read(2, body, { status })).status).toBe('error')
      expect(store.doc.precheckState?.lastError).toBe(
        'Could not read the selected field from the public JSON source',
      )
      expect((await read(3, '{"due":15}')).status).toBe('pending')
      expect(deliveries).toEqual([])
    },
  )

  test('a temporary authorization block before the GET interrupts confirmation without reading the source', async () => {
    const { read, deliveries, requests, store } = confirmationFixture()

    await read(0, '{"due":10}')
    expect((await read(1, '{"due":15}')).status).toBe('pending')
    const baseline = store.doc.precheckState?.lastHash

    await expect(
      read(2, '{"due":15}', {
        authorize: async () => {
          throw new Error('Temporarily blocked')
        },
      }),
    ).rejects.toThrow('Temporarily blocked')
    expect(requests()).toBe(2)
    expect(store.doc.precheckState?.lastHash).toBe(baseline)
    expect(store.doc.precheckState?.confirmation?.candidate).toBeUndefined()
    expect((await read(3, '{"due":15}')).status).toBe('pending')
    expect(deliveries).toEqual([])
    expect((await read(4, '{"due":15}')).status).toBe('changed')
    expect(deliveries).toHaveLength(1)
  })

  test('an expired reserved delivery retries with the same key but never creates another delivery', async () => {
    const { read, deliveries } = confirmationFixture()

    await read(0, '{"due":10}')
    await read(1, '{"due":15}')
    await expect(read(2, '{"due":15}', { failDispatch: true })).rejects.toThrow('Dispatch failed')
    expect((await read(2, '{"due":15}', { scheduled: 3 })).status).toBe('changed')
    expect((await read(2, '{"due":15}', { scheduled: 4 })).status).toBe('skipped')
    expect(deliveries).toHaveLength(2)
    expect(deliveries[0]).toEqual(deliveries[1])
  })

  test('a source revision or revoked permission during the read prevents dispatch', async () => {
    const { read, deliveries, store } = confirmationFixture()

    await read(0, '{"due":10}')
    await read(1, '{"due":15}')
    expect(
      (
        await read(2, '{"due":15}', {
          onRead: () => {
            store.doc.configRevision = 3
            store.doc.precheckRevision = 1
          },
        })
      ).status,
    ).toBe('skipped')
    expect((await read(3, '{"due":15}')).status).toBe('pending')
    let allowed = true

    await expect(
      read(4, '{"due":15}', {
        onRead: () => {
          allowed = false
        },
        authorize: () =>
          allowed ? allowAuthorized() : Promise.reject(new Error('Permission revoked')),
      }),
    ).rejects.toThrow('Permission revoked')
    expect((await read(5, '{"due":15}')).status).toBe('pending')
    expect(deliveries).toEqual([])
  })

  test('a concurrent authorization failure interrupts the pending pair before the claim', async () => {
    const { read, deliveries, store } = confirmationFixture()

    await read(0, '{"due":10}')
    await read(1, '{"due":15}')
    const ready = Promise.withResolvers<boolean>()
    const resume = Promise.withResolvers<boolean>()
    let calls = 0
    const slow = read(2, '{"due":15}', {
      authorize: async () => {
        if (++calls === 2) {
          ready.resolve(true)
          await resume.promise
        }

        return allowAuthorized()
      },
    })

    await ready.promise
    try {
      await expect(
        read(2, '{"due":15}', {
          authorize: () => Promise.reject(new Error('Temporary denial')),
        }),
      ).rejects.toThrow('Temporary denial')
      expect(store.doc.precheckState?.confirmation?.candidate).toBeUndefined()
    } finally {
      resume.resolve(true)
    }
    expect((await slow).status).toBe('skipped')
    expect(deliveries).toHaveLength(0)
    expect((await read(3, '{"due":15}')).status).toBe('pending')
    expect((await read(4, '{"due":15}')).status).toBe('changed')
    expect(deliveries).toHaveLength(1)
  })

  test('a stale interruption cannot erase a replacement lease for the same delivery', async () => {
    const { read, deliveries, store } = confirmationFixture()

    await read(0, '{"due":10}')
    await read(1, '{"due":15}')
    await expect(read(2, '{"due":15}', { failDispatch: true })).rejects.toThrow('Dispatch failed')
    const pending = store.doc.precheckState?.inFlight

    expect(pending).toBeDefined()
    await expect(
      read(2, '{"due":15}', {
        scheduled: 3,
        authorize: () => {
          if (pending) pending.token = 'other-worker'

          return Promise.reject(new Error('Blocked during recovery'))
        },
      }),
    ).rejects.toThrow('Blocked during recovery')
    expect(store.doc.precheckState?.inFlight?.token).toBe('other-worker')
    expect(store.doc.precheckState?.confirmation?.candidate).toBeDefined()
    expect(deliveries).toHaveLength(1)
  })
})
