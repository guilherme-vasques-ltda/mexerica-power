import { describe, expect, test } from 'bun:test'

import { memoryReviewStore } from '@/lib/test/fake-gmail-review-store'

import { createGmailReviewService } from './gmail-review-service'
import { createGmailSuspension, withGmailSuspension } from './gmail-suspension'

import type { LocalState, RemoteState } from './gmail-review-snapshot'
import type { OriginBinding } from './gmail-review-store'
import type { InstanceKey, InstanceRow, PluginStore } from './plugins/platform/store'

const ID = 'mexerica.gmail'
const asker = { teamId: 'team', userId: 'owner', botId: 'bot', accountId: 'acct' }

function fakeStore(off: [InstanceKey['subjectKind'], string][] = [], fail = false) {
  const reads: InstanceKey[] = []
  const rows = new Map(off.map(([kind, id]) => [`${kind}:${id}`, { denied: [] as string[] }]))
  const store: PluginStore = {
    get: async (key) => {
      reads.push(key)
      if (fail) throw new Error('database down')
      const hit = rows.get(`${key.subjectKind}:${key.subjectId}`)

      return hit && key.pluginId === ID
        ? {
            found: true,
            row: {
              ...key,
              desired: 'inactive',
              denied: hit.denied,
              approved: [],
            } as unknown as InstanceRow,
          }
        : { found: false }
    },
  }

  return { store, reads, rows }
}

describe('Gmail suspension by the plugin platform', () => {
  test('with the platform off nothing is read and nothing is suspended', async () => {
    const { store, reads } = fakeStore([['team', 'team']], true)

    expect(await createGmailSuspension({ enabled: () => false, store })(asker)).toBe(false)
    expect(reads).toEqual([])
  })

  test('without a record nothing is suspended', async () => {
    expect(
      await createGmailSuspension({ enabled: () => true, store: fakeStore().store })(asker),
    ).toBe(false)
  })

  test.each([
    ['team', 'team'],
    ['user', 'owner'],
    ['bot', 'bot'],
    ['channel', 'acct'],
  ] as const)(
    'a suspended %s suspends reads and sends, but not another account or team',
    async (kind, id) => {
      const suspended = createGmailSuspension({
        enabled: () => true,
        store: fakeStore([[kind, id]]).store,
      })

      expect(await suspended(asker)).toBe(true)
      expect(await suspended(asker, 'send')).toBe(true)
      expect(await suspended({ teamId: 'team2', userId: 'o2', botId: 'b2', accountId: 'a2' })).toBe(
        false,
      )
    },
  )

  test('a failure to read suspends', async () => {
    expect(
      await createGmailSuspension({ enabled: () => true, store: fakeStore([], true).store })(asker),
    ).toBe(true)
  })
})

const NOW = Date.parse('2026-12-15T12:00:00.000Z')
const origin: OriginBinding = {
  sub: 'owner',
  own: 'owner',
  sid: 'session-1',
  tid: 'team',
  hum: true,
  jti: 'jti-1',
  iat: Math.floor(NOW / 1000) - 60,
  exp: Math.floor(NOW / 1000) + 3600,
  ori: 'https://api.test',
}
const scope = { teamId: 'team', ownerId: 'owner', sessionId: 'session-1' }
const local: LocalState = {
  botId: 'bot',
  credentialId: 'acct',
  credentialFingerprint: 'fp',
  login: 'owner@example.test',
  composioAccountId: 'ca_1',
  composioUserId: 'team:owner',
  policyRevision: 1,
}
const remote: RemoteState = {
  accountStatus: 'ACTIVE',
  accountUserId: 'team:owner',
  accountToolkit: 'gmail',
  verifiedLogin: 'owner@example.test',
  tool: {
    slug: 'GMAIL_SEND_EMAIL',
    toolkit: 'gmail',
    version: 'v',
    schemaHash: 's',
    plainTextFlag: true,
  },
}

function review(off: ReturnType<typeof fakeStore>) {
  const sends: string[] = []
  const store = memoryReviewStore(() => NOW)
  let n = 0
  const service = createGmailReviewService({
    store,
    local: withGmailSuspension(
      async () => structuredClone(local),
      createGmailSuspension({ enabled: () => true, store: off.store }),
    ),
    remote: async () => structuredClone(remote),
    send: async (body) => {
      sends.push(body)

      return 'sent'
    },
    now: () => NOW,
    newId: () => `id-${String(++n)}`,
  })

  return { service, store, sends }
}

const mail = { to: 'ana@example.test', subject: 'Oi', body: 'Olá' }
const decision = (revision: string) =>
  new TextEncoder().encode(JSON.stringify({ decision: 'allow', revision }))

describe('a Gmail review under suspension', () => {
  test('without a record the owner approves and the message goes', async () => {
    const { service, store, sends } = review(fakeStore())
    const { approvalId } = await service.propose({ origin, selection: null, requestId: 'r1', mail })
    const doc = await store.get(scope, approvalId)
    const result = await service.decide(scope, approvalId, decision(doc!.revision))

    expect(result.status).toBe(200)
    expect(sends).toHaveLength(1)
  })

  test('a suspended account takes no proposal', async () => {
    const { service, store } = review(fakeStore([['channel', 'acct']]))

    await expect(
      service.propose({ origin, selection: null, requestId: 'r1', mail }),
    ).rejects.toMatchObject({ code: 'gmail_review_unavailable' })
    expect(await store.findRequest(scope, 'r1')).toBeNull()
  })

  test.each([
    ['team', 'team'],
    ['user', 'owner'],
    ['bot', 'bot'],
    ['channel', 'acct'],
  ] as const)(
    'suspending the %s between the proposal and the approval stops the send',
    async (kind, id) => {
      const off = fakeStore()
      const { service, store, sends } = review(off)
      const { approvalId } = await service.propose({
        origin,
        selection: null,
        requestId: 'r1',
        mail,
      })
      const doc = await store.get(scope, approvalId)

      off.rows.set(`${kind}:${id}`, { denied: [] })
      const result = await service.decide(scope, approvalId, decision(doc!.revision))

      expect(result.status).toBe(409)
      expect(result.body).toEqual({ code: 'stale' })
      expect(sends).toEqual([])
      expect((await store.get(scope, approvalId))?.status).toBe('stale')
    },
  )
})
