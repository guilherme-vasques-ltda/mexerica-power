import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { MongoServerError, ObjectId } from 'mongodb'

import { config } from '@/config'
import { encryptWebhookSecret } from '@/lib/byos/secrets'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useMcpNotifications } from '@/lib/test/doubles/mcp-notifications'
import { RETRY_WINDOW_MS, deliverDueWebhooks, sendWebhook } from '@/lib/webhooks/deliver'

import { generateWebhookSigningSecret, verifyWebhookSignature } from './signing'

import type { TeamWebhook, WebhookDelivery } from '@/lib/webhooks/store'

const savedLinodeKey = process.env.LINODE_BYOK_ENCRYPTION_KEY
const savedAllowPrivateHosts = config.byos.outbound.allowPrivateHosts

type Doc = Record<string, unknown>
const tables = new Map<string, Doc[]>()
const table = (name: string) => {
  const rows = tables.get(name) ?? []

  tables.set(name, rows)

  return rows
}

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([field, want]) => {
    if (want && typeof want === 'object' && '$lte' in want) {
      return (doc[field] as Date) <= (want as { $lte: Date }).$lte
    }

    return String(doc[field]) === String(want)
  })
}

const ONCE = ['webhookId', 'sessionId', 'type', 'stateHash']

function collection(name: string) {
  const rows = table(name)

  return {
    findOne: async (filter: Doc) => rows.find((row) => matches(row, filter)) ?? null,
    findOneAndUpdate: async (filter: Doc, update: { $set?: Doc }) => {
      const row = rows
        .filter((r) => matches(r, filter))
        .sort((a, b) => Number(a.nextAttemptAt) - Number(b.nextAttemptAt))[0]

      if (!row) return null
      const before = { ...row }

      if (update.$set) Object.assign(row, update.$set)

      return before
    },
    updateOne: async (filter: Doc, update: { $set?: Doc; $unset?: Doc }) => {
      const row = rows.find((r) => matches(r, filter))

      if (!row) return { modifiedCount: 0 }
      const next = { ...row, ...(update.$set ?? {}) }

      if (
        name === 'team_webhook_deliveries' &&
        next.stateHash &&
        rows.some((r) => r !== row && ONCE.every((k) => String(r[k]) === String(next[k])))
      ) {
        throw new MongoServerError({ message: 'duplicate key', code: 11000 })
      }
      if (update.$set) Object.assign(row, update.$set)
      for (const key of Object.keys(update.$unset ?? {})) Reflect.deleteProperty(row, key)

      return { modifiedCount: 1 }
    },
  }
}

useDb({ db: () => ({ collection }) as never })

let role: string | null = 'ADMINISTRATOR'
let readable = true
let conversationAccessOverrides: { generalAccess?: 'none' | 'view'; avatar?: string } = {}
let notificationRequests: unknown[] | undefined

useIdentity({
  getTeamMembership: async () => (role ? { role } : null),
})
useAgentDb({
  getReadableConversation: async (sessionId) =>
    readable
      ? {
          sessionId,
          userId: 'admin-1',
          teamId: 'team-1',
          messageCount: 1,
          generalAccess: conversationAccessOverrides.generalAccess ?? 'view',
          ...(conversationAccessOverrides.avatar
            ? { avatar: conversationAccessOverrides.avatar }
            : {}),
        }
      : null,
})
useMcpNotifications({
  sessionNotification: async (sessionId) => ({
    id: 'hash-1',
    notification: {
      jsonrpc: '2.0',
      method: 'notifications/nuphos/session',
      params: {
        session_id: sessionId,
        status: 'waiting_for_input',
        message_count: 1,
        ...(notificationRequests ? { requests: notificationRequests } : {}),
      },
    },
  }),
})

let replyStatus = 200
let replyHeaders: Record<string, string> = {}
const received: { headers: Headers; rawBody: string }[] = []
let server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  process.env.LINODE_BYOK_ENCRYPTION_KEY = 'a'.repeat(64)
  config.byos.outbound.allowPrivateHosts = true
  server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      received.push({ headers: req.headers, rawBody: await req.text() })

      return new Response(null, { status: replyStatus, headers: replyHeaders })
    },
  })
})

afterAll(async () => {
  if (savedLinodeKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
  else process.env.LINODE_BYOK_ENCRYPTION_KEY = savedLinodeKey
  config.byos.outbound.allowPrivateHosts = savedAllowPrivateHosts
  await server.stop(true)
})

const hookId = new ObjectId()
const createdAt = new Date(Date.now() - 5_000)
const now = new Date()

function makeHook(overrides: Partial<TeamWebhook> = {}): TeamWebhook {
  return {
    _id: hookId,
    teamId: 'team-1',
    name: 'Ops',
    url: `http://127.0.0.1:${String(server.port)}/hook`,
    events: ['session.input_required', 'session.turn.completed'],
    headers: [],
    enabled: true,
    createdBy: 'admin-1',
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  }
}

function queue(id: string, extra: Partial<WebhookDelivery> = {}): WebhookDelivery {
  const row: WebhookDelivery = {
    _id: id,
    webhookId: hookId,
    teamId: 'team-1',
    sessionId: 'session-1',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: createdAt,
    createdAt,
    ...extra,
  }

  table('team_webhook_deliveries').push(row)

  return row
}

beforeEach(() => {
  tables.clear()
  received.length = 0
  replyStatus = 200
  replyHeaders = {}
  role = 'ADMINISTRATOR'
  readable = true
  conversationAccessOverrides = {}
  notificationRequests = undefined
})

describe('webhook delivery hardening & MEP-296 regressions', () => {
  test('signs deliveries with X-Mexerica-* headers and clears body after delivery', async () => {
    const secret = generateWebhookSigningSecret()
    const prevSecret = generateWebhookSigningSecret()

    table('team_webhooks').push(
      makeHook({
        signingSecret: encryptWebhookSecret(secret),
        previousSigningSecret: {
          value: encryptWebhookSecret(prevSecret),
          expiresAt: new Date(now.getTime() + 60_000),
        },
      }),
    )
    const row = queue('evt_sig_1')

    await deliverDueWebhooks(now)
    expect(row.state).toBe('delivered')
    expect(row.body).toBeUndefined()
    expect(row.lastStatus).toBe(200)
    expect(row.deliveredAt).toBeInstanceOf(Date)
    expect(received).toHaveLength(1)

    const { headers, rawBody } = received[0]!
    const sig = headers.get('x-mexerica-signature-256')
    const nowSeconds = Math.floor(now.getTime() / 1000)

    expect(headers.get('x-mexerica-delivery')).toBe('evt_sig_1')
    expect(headers.get('webhook-id')).toBe('evt_sig_1')
    expect(headers.get('x-mexerica-event')).toBe('session.input_required')
    expect(verifyWebhookSignature({ header: sig, body: rawBody, secret, nowSeconds })).toBe(true)
    expect(
      verifyWebhookSignature({ header: sig, body: rawBody, secret: prevSecret, nowSeconds }),
    ).toBe(true)
  })

  test('MEP-296: demoting creator or revoking read access before retry aborts without HTTP call', async () => {
    table('team_webhooks').push(makeHook())
    replyStatus = 503
    const row = queue('evt_retry_auth')

    await deliverDueWebhooks(now)
    expect(row.state).toBe('pending')
    expect(row.body).toBeString()
    expect(received).toHaveLength(1)

    role = 'MEMBER'
    replyStatus = 200
    await deliverDueWebhooks(row.nextAttemptAt)
    expect(row.state).toBe('skipped')
    expect(row.body).toBeUndefined()
    expect(received).toHaveLength(1)
  })

  test('MEP-296: revoking session read access or unsubscribing event before retry aborts', async () => {
    const hook = makeHook()

    table('team_webhooks').push(hook)
    replyStatus = 503
    const rowA = queue('evt_retry_read')

    await deliverDueWebhooks(now)
    expect(received).toHaveLength(1)

    readable = false
    await deliverDueWebhooks(rowA.nextAttemptAt)
    expect(rowA.state).toBe('skipped')
    expect(received).toHaveLength(1)

    readable = true
    const rowB = queue('evt_retry_unsub', { sessionId: 'session-2', nextAttemptAt: now })

    await deliverDueWebhooks(now)
    expect(received).toHaveLength(2)
    hook.events = ['task.reported']
    await deliverDueWebhooks(rowB.nextAttemptAt)
    expect(rowB.state).toBe('skipped')
    expect(received).toHaveLength(2)
  })

  test('respects Retry-After on 429 and caps at 1 hour', async () => {
    table('team_webhooks').push(makeHook())
    replyStatus = 429
    replyHeaders = { 'Retry-After': '120' }
    const row = queue('evt_retry_after')

    await deliverDueWebhooks(now)
    expect(row.state).toBe('pending')
    expect(row.nextAttemptAt.getTime() - now.getTime()).toBeGreaterThanOrEqual(120_000)

    const secondAttemptAt = row.nextAttemptAt

    replyHeaders = { 'Retry-After': '999999' }
    await deliverDueWebhooks(secondAttemptAt)
    expect(row.nextAttemptAt.getTime() - secondAttemptAt.getTime()).toBe(3_600_000)
  })

  test('does not follow 302 redirects and fails without retry', async () => {
    table('team_webhooks').push(makeHook())
    replyStatus = 302
    replyHeaders = { Location: 'http://127.0.0.1:9/internal' }
    const row = queue('evt_redir')

    await deliverDueWebhooks(now)
    expect(row.state).toBe('failed')
    expect(row.attempts).toBe(1)
    expect(row.body).toBeString()
    expect(received).toHaveLength(1)
  })

  test('refuses non-https URLs in sendWebhook when private hosts are disallowed', async () => {
    config.byos.outbound.allowPrivateHosts = false
    try {
      const result = await sendWebhook(
        { url: 'http://hooks.example.com/plain', headers: [] },
        'evt_plain',
        '{}',
        'webhook.test',
      )

      expect(result.ok).toBe(false)
      expect(result.retry).toBe(false)
      expect(result.error).toContain('https://')
    } finally {
      config.byos.outbound.allowPrivateHosts = true
    }
  })

  test('strips raw tool input from tool_authorization webhook payloads', async () => {
    notificationRequests = [
      {
        request_id: 'req-1',
        category: 'tool_authorization',
        tool: 'bash',
        input: { command: 'cat /etc/shadow' },
        asked_at: '2026-06-01T12:00:00Z',
      },
    ]
    table('team_webhooks').push(makeHook())
    queue('evt_sanitized')

    await deliverDueWebhooks(now)
    expect(received).toHaveLength(1)
    const parsed = JSON.parse(received[0]!.rawBody) as {
      data: { requests: Record<string, unknown>[] }
    }

    expect(parsed.data.requests).toEqual([
      {
        request_id: 'req-1',
        category: 'tool_authorization',
        tool: 'bash',
        asked_at: '2026-06-01T12:00:00Z',
      },
    ])
  })

  test('skips principal-owned private sessions, Bots, and demoted team scopes for via=team deliveries', async () => {
    const hook = makeHook({ scope: 'team' })

    table('team_webhooks').push(hook)

    conversationAccessOverrides = { generalAccess: 'none' }
    const privateRow = queue('evt_team_priv', { via: 'team', sessionId: 'sess-priv' })

    await deliverDueWebhooks(now)
    expect(privateRow.state).toBe('skipped')
    expect(received).toHaveLength(0)

    conversationAccessOverrides = { generalAccess: 'view', avatar: '07-ada' }
    const botRow = queue('evt_team_bot', {
      via: 'team',
      sessionId: 'sess-bot',
      nextAttemptAt: now,
    })

    await deliverDueWebhooks(now)
    expect(botRow.state).toBe('skipped')
    expect(received).toHaveLength(0)

    conversationAccessOverrides = { generalAccess: 'view' }
    hook.scope = 'session'
    const staleTeamRow = queue('evt_team_downgraded', {
      via: 'team',
      sessionId: 'sess-shared',
      nextAttemptAt: now,
    })

    await deliverDueWebhooks(now)
    expect(staleTeamRow.state).toBe('skipped')
    expect(received).toHaveLength(0)
  })

  test('returns non-retryable error when secret decryption fails in sendWebhook', async () => {
    const key = process.env.LINODE_BYOK_ENCRYPTION_KEY

    delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    try {
      const result = await sendWebhook(
        {
          url: `http://127.0.0.1:${String(server.port)}/hook`,
          headers: [],
          signingSecret: {
            v: 1,
            alg: 'A256GCM',
            keyId: 'default',
            iv: 'AA==',
            authTag: 'AA==',
            ciphertext: 'AA==',
          },
        },
        'evt_bad_key',
        '{}',
        'webhook.test',
      )

      expect(result.ok).toBe(false)
      expect(result.retry).toBe(false)
      expect(result.error).toBeString()
    } finally {
      process.env.LINODE_BYOK_ENCRYPTION_KEY = key
    }
  })

  test('manual retry uses retryWindowStartAt so deliveries older than 24h still retry once re-queued', async () => {
    table('team_webhooks').push(makeHook())
    replyStatus = 503
    const oldCreatedAt = new Date(now.getTime() - RETRY_WINDOW_MS - 60_000)
    const row = queue('evt_manual_retry', {
      createdAt: oldCreatedAt,
      retryWindowStartAt: now,
      nextAttemptAt: now,
    })

    await deliverDueWebhooks(now)
    expect(row.state).toBe('pending')
    expect(row.attempts).toBe(1)
  })
})
