// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'

import { memoryReviewStore } from '@/lib/test/fake-gmail-review-store'
import { testReviewSealer } from '@/lib/test/gmail-review-test-sealer'

import { ReviewChanged, ReviewUnavailable } from './gmail-review-composio'
import { openContent, sealContent } from './gmail-review-sealing'
import { createGmailReviewService } from './gmail-review-service'

import type { SendOutcome } from './gmail-review-composio'
import type { ReviewDeps, DecisionResult } from './gmail-review-service'
import type { LocalState, RemoteState } from './gmail-review-snapshot'
import type { OriginBinding } from './gmail-review-store'

const NOW = Date.parse('2026-12-15T12:00:00.000Z')
const origin: OriginBinding = {
  sub: 'owner',
  own: 'owner',
  sid: 'session-1',
  tid: 'team-1',
  hum: true,
  jti: 'jti-1',
  iat: Math.floor(NOW / 1000) - 60,
  exp: Math.floor(NOW / 1000) + 3600,
  ori: 'https://api.test',
}
const scope = { teamId: 'team-1', ownerId: 'owner', sessionId: 'session-1' }
const mail = { to: 'ana@example.test', subject: 'Relatório', body: 'Olá,\r\nsegue.' }

const baseLocal = (): LocalState => ({
  botId: 'bot-1',
  credentialId: 'cred-1',
  credentialFingerprint: 'fp-1',
  login: 'Owner@Example.test',
  composioAccountId: 'ca_1',
  composioUserId: 'team-1:owner',
  policyRevision: 2,
})
const baseRemote = (): RemoteState => ({
  accountStatus: 'ACTIVE',
  accountUserId: 'team-1:owner',
  accountToolkit: 'gmail',
  verifiedLogin: 'owner@example.test',
  tool: {
    slug: 'GMAIL_SEND_EMAIL',
    toolkit: 'gmail',
    version: '20251201_00',
    schemaHash: 'schema-1',
    plainTextFlag: true,
  },
})

let local: LocalState
let remote: RemoteState
let localFailure: Error | null
let remoteFailure: Error | null
let outcome: SendOutcome
let sends: { body: string; timeoutMs: number }[]
let clock: number
let ids: number
let reads: string[]
let hooks: {
  afterRemote?: () => void
  beforeLocal?: (call: number) => void
  hangRemote?: boolean
}
let store: ReturnType<typeof memoryReviewStore>

const service = (recipientSource?: ReviewDeps['recipientSource']) =>
  createGmailReviewService({
    recipientSource,
    store,
    local: () => {
      reads.push('local')
      hooks.beforeLocal?.(reads.filter((r) => r === 'local').length)
      if (localFailure) return Promise.reject(localFailure)

      return Promise.resolve(structuredClone(local))
    },
    remote: () => {
      reads.push('remote')
      if (hooks.hangRemote)
        return new Promise<never>(() => {
          /* intentionally unsettled */
        })
      if (remoteFailure) return Promise.reject(remoteFailure)
      const state = structuredClone(remote)

      hooks.afterRemote?.()

      return Promise.resolve(state)
    },
    send: (body, timeoutMs) => {
      sends.push({ body, timeoutMs })

      return Promise.resolve(outcome)
    },
    now: () => clock,
    newId: () => {
      ids += 1

      return `id-${String(ids)}`
    },
  })

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

async function propose() {
  return service().propose({ origin, selection: null, requestId: 'req-1', mail })
}

async function pending() {
  const created = await propose()
  const doc = await store.get(scope, created.approvalId)

  return { id: created.approvalId, revision: doc!.revision }
}

beforeEach(() => {
  local = baseLocal()
  remote = baseRemote()
  localFailure = null
  remoteFailure = null
  outcome = 'sent'
  sends = []
  clock = NOW
  ids = 0
  reads = []
  hooks = {}
  store = memoryReviewStore(() => clock)
})

describe('proposing', () => {
  test('stores the checked message and answers with its id, status and deadline only', async () => {
    const created = await propose()

    expect(created).toEqual({
      approvalId: 'id-1',
      status: 'pending',
      expiresAt: new Date(NOW + 10 * 60_000),
    })
    const doc = await store.get(scope, 'id-1')

    expect(doc?.content).toEqual({ to: mail.to, subject: mail.subject, body: 'Olá,\nsegue.' })
    expect(doc?.from).toBe('Owner@Example.test')
    expect(doc?.revision).toMatch(/^gmail\.send\.v1:/u)
    expect(sends).toHaveLength(0)
  })

  test('the deadline never outlives the proposing token', async () => {
    const short = { ...origin, exp: Math.floor(NOW / 1000) + 120 }
    const created = await service().propose({
      origin: short,
      selection: null,
      requestId: 'r',
      mail,
    })

    expect(created.expiresAt).toEqual(new Date(short.exp * 1000))
    await expect(
      service().propose({
        origin: { ...origin, exp: Math.floor(NOW / 1000) + 30 },
        selection: null,
        requestId: 'r2',
        mail,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'origin_expiring' })
  })

  test('a replay is answered from the record before any remote read', async () => {
    const first = await propose()

    reads = []
    remoteFailure = new ReviewUnavailable('remote_down')
    localFailure = new ReviewUnavailable('local_down')
    const again = await propose()

    expect(again).toEqual(first)
    await expect(
      service().propose({
        origin,
        selection: null,
        requestId: 'req-1',
        mail: { ...mail, subject: 'Outro' },
      }),
    ).rejects.toMatchObject({ status: 409, code: 'request_id_reused' })
    await expect(
      service().propose({ origin, selection: 'cred-2', requestId: 'req-1', mail }),
    ).rejects.toMatchObject({ status: 409, code: 'request_id_reused' })
    expect(reads).toEqual([])
  })

  test('a replay is scoped to its own conversation and owner', async () => {
    await propose()
    reads = []
    const other = await service().propose({
      origin: { ...origin, sid: 'session-2' },
      selection: null,
      requestId: 'req-1',
      mail,
    })

    expect(other.approvalId).toBe('id-2')
    expect(reads).toEqual(['local', 'remote'])
  })

  test('refuses an invalid field with 422, naming only the field', async () => {
    await expect(
      service().propose({
        origin,
        selection: null,
        requestId: 'r',
        mail: { ...mail, subject: 'a\r\nBcc: x@y.test' },
      }),
    ).rejects.toMatchObject({ status: 422, code: 'invalid_field', details: { field: 'subject' } })
  })

  test('refuses an account it cannot vouch for, and never falls back to sending', async () => {
    for (const change of [
      () => {
        remote.accountStatus = 'EXPIRED'
      },
      () => {
        remote.verifiedLogin = 'someone@else.test'
      },
      () => {
        remote.verifiedLogin = ''
      },
      () => {
        remote.accountToolkit = 'googledrive'
      },
      () => {
        remote.accountUserId = 'team-1:other'
      },
    ]) {
      remote = baseRemote()
      change()
      await expect(
        service().propose({ origin, selection: null, requestId: `r-${String(ids)}`, mail }),
      ).rejects.toMatchObject({ status: 409, code: 'gmail_review_unavailable' })
    }
    remote = baseRemote()
    remoteFailure = new ReviewChanged('tool_incompatible')
    await expect(propose()).rejects.toMatchObject({ status: 409 })
    remoteFailure = new ReviewUnavailable('tool_unavailable')
    await expect(propose()).rejects.toMatchObject({ status: 503 })
    expect(sends).toHaveLength(0)
  })

  test('requires a token id to bind the proposal to', async () => {
    await expect(
      service().propose({ origin: { ...origin, jti: '' }, selection: null, requestId: 'r', mail }),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('deciding', () => {
  test('reject sends nothing and needs no remote read', async () => {
    const { id, revision } = await pending()

    reads = []
    const result = await service().decide(scope, id, json({ revision, decision: 'reject' }))

    expect(result).toEqual({ status: 200, body: { approvalId: id, status: 'rejected' } })
    expect(reads).toEqual([])
    expect(sends).toHaveLength(0)
    expect((await store.get(scope, id))?.content).toBeUndefined()
  })

  test('allow sends the original exactly once, with the pinned version', async () => {
    const { id, revision } = await pending()
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 200, body: { approvalId: id, status: 'sent' } })
    expect(sends).toHaveLength(1)
    expect(JSON.parse(sends[0]!.body)).toEqual({
      connected_account_id: 'ca_1',
      user_id: 'team-1:owner',
      arguments: {
        recipient_email: mail.to,
        subject: mail.subject,
        body: 'Olá,\nsegue.',
        is_html: false,
      },
      version: '20251201_00',
    })
    expect(sends[0]!.timeoutMs).toBeLessThanOrEqual(15_000)
    expect(await store.get(scope, id)).toMatchObject({ status: 'sent' })
    // Checked locally, then remotely, then locally again, before the one send.
    expect(reads).toEqual(['local', 'remote', 'local', 'remote', 'local'])
  })

  test('edit sends the edited subject and body to the original recipient', async () => {
    const { id, revision } = await pending()
    const result = await service().decide(
      scope,
      id,
      json({ revision, decision: 'edit_allow', edit: { subject: 'Novo', body: 'Texto\r\nnovo' } }),
    )

    expect(result.body).toMatchObject({ status: 'sent' })
    expect(JSON.parse(sends[0]!.body).arguments).toEqual({
      recipient_email: mail.to,
      subject: 'Novo',
      body: 'Texto\nnovo',
      is_html: false,
    })
    expect((await store.get(scope, id))?.finalDigest).toMatch(/^[0-9a-f]{64}$/u)
  })

  test('invalid requests keep the proposal pending and send nothing', async () => {
    const { id, revision } = await pending()
    const cases: [Uint8Array, DecisionResult['status']][] = [
      [new TextEncoder().encode('{'), 400],
      [json({ revision, decision: 'allow', to: 'x@y.test' }), 400],
      [new Uint8Array(64 * 1024 + 1).fill(32), 413],
      [json({ revision, decision: 'edit_allow', edit: { subject: 'a\nb', body: 'x' } }), 422],
      [
        json({
          revision,
          decision: 'edit_allow',
          edit: { subject: mail.subject, body: 'Olá,\nsegue.' },
        }),
        422,
      ],
    ]

    for (const [body, status] of cases) {
      expect((await service().decide(scope, id, body)).status).toBe(status)
    }
    expect((await store.get(scope, id))?.status).toBe('pending')
    expect(sends).toHaveLength(0)
  })

  test('422 names the field and never echoes what was sent', async () => {
    const { id, revision } = await pending()
    const result = await service().decide(
      scope,
      id,
      json({ revision, decision: 'edit_allow', edit: { subject: 'SEGREDO\n', body: 'x' } }),
    )

    expect(result).toEqual({
      status: 422,
      body: { code: 'invalid_field', field: 'subject', problem: 'forbidden_character' },
    })
  })

  test('a stale revision, a second decision, an expired or foreign proposal send nothing', async () => {
    const { id, revision } = await pending()

    expect(
      await service().decide(scope, id, json({ revision: 'gmail.send.v1:old', decision: 'allow' })),
    ).toMatchObject({ status: 409, body: { code: 'revision_mismatch' } })
    expect(
      await service().decide(
        { ...scope, ownerId: 'other' },
        id,
        json({ revision, decision: 'allow' }),
      ),
    ).toMatchObject({ status: 404 })
    await service().decide(scope, id, json({ revision, decision: 'reject' }))
    expect(await service().decide(scope, id, json({ revision, decision: 'allow' }))).toMatchObject({
      status: 409,
      body: { code: 'already_decided', status: 'rejected' },
    })

    const second = await service().propose({ origin, selection: null, requestId: 'r2', mail })
    const doc = await store.get(scope, second.approvalId)

    clock += 10 * 60_000
    expect(
      await service().decide(
        scope,
        second.approvalId,
        json({ revision: doc!.revision, decision: 'allow' }),
      ),
    ).toMatchObject({ status: 409, body: { code: 'expired' } })
    expect((await store.get(scope, second.approvalId))?.content).toBeUndefined()
    expect(sends).toHaveLength(0)
  })

  const proofs = Array.from({ length: 5 }, (_, index) => index + 1).flatMap((round) =>
    ['other-account', 'other-team', 'stale-revision', 'expired'].map((kind) => ({
      round,
      kind,
    })),
  )

  test.each(proofs)('review refuses $kind (round $round)', async ({ round, kind }) => {
    const { id, revision } = await pending()
    const caller =
      kind === 'other-account'
        ? { ...scope, ownerId: `other-user-${round}` }
        : kind === 'other-team'
          ? { ...scope, teamId: `other-team-${round}` }
          : scope

    if (kind === 'expired') clock += 10 * 60_000 + round
    const result = await service().decide(
      caller,
      id,
      json({
        decision: 'allow',
        revision: kind === 'stale-revision' ? `gmail.send.v1:old-${round}` : revision,
      }),
    )

    expect(result.status).toBe(kind.startsWith('other-') ? 404 : 409)
    expect(sends).toHaveLength(0)
  })

  const changes: [string, 'local' | 'remote', () => void][] = [
    [
      'profile',
      'remote',
      () => {
        remote.verifiedLogin = 'other@example.test'
      },
    ],
    [
      'ACTIVE',
      'remote',
      () => {
        remote.accountStatus = 'INACTIVE'
      },
    ],
    [
      'account',
      'local',
      () => {
        local.composioAccountId = 'ca_2'
      },
    ],
    [
      'grant',
      'local',
      () => {
        local.botId = 'bot-2'
      },
    ],
    [
      'credential',
      'local',
      () => {
        local.credentialFingerprint = 'fp-2'
      },
    ],
    [
      'credential id',
      'local',
      () => {
        local.credentialId = 'cred-2'
      },
    ],
    [
      'policy revision',
      'local',
      () => {
        local.policyRevision = 3
      },
    ],
    [
      'policy removed',
      'local',
      () => {
        local.policyRevision = null
      },
    ],
    [
      'tool version',
      'remote',
      () => {
        remote.tool.version = '20260101_00'
      },
    ],
    [
      'schema',
      'remote',
      () => {
        remote.tool.schemaHash = 'schema-2'
      },
    ],
    [
      'plain text flag',
      'remote',
      () => {
        remote.tool.plainTextFlag = false
      },
    ],
  ]

  for (const [name, side, change] of changes) {
    test(`a change of ${name} between proposal and approval sends nothing (409 stale)`, async () => {
      const { id, revision } = await pending()

      change()
      const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

      expect(result).toEqual({ status: 409, body: { code: 'stale' } })
      expect(sends).toHaveLength(0)
      expect(await store.get(scope, id)).toMatchObject({ status: 'stale' })
    })

    // The last local reading comes after the remote one; a remote change after the last
    // remote reading is the documented gap no local check can close.
    if (side === 'local') {
      test(`a change of ${name} after the remote check, before sending, sends nothing`, async () => {
        const { id, revision } = await pending()

        hooks.afterRemote = () => {
          if (reads.filter((r) => r === 'remote').length === 2) change()
        }
        const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

        expect(result).toEqual({ status: 409, body: { code: 'stale' } })
        expect(sends).toHaveLength(0)
      })
    }
  }

  test('a refused or revoked origin after the claim sends nothing, before or after the remote check', async () => {
    for (const reason of ['origin_revoked', 'origin_expired', 'conversation_changed']) {
      for (const failingCall of [1, 2]) {
        const created = await service().propose({
          origin,
          selection: null,
          requestId: `${reason}-${String(failingCall)}`,
          mail,
        })
        const { revision } = (await store.get(scope, created.approvalId))!

        reads = []
        hooks.beforeLocal = (call) => {
          if (call === failingCall) localFailure = new ReviewChanged(reason)
        }
        const result = await service().decide(
          scope,
          created.approvalId,
          json({ revision, decision: 'allow' }),
        )

        // An expired token ends the review expired; any other refusal, stale.
        const code = reason === 'origin_expired' ? 'expired' : 'stale'

        expect(result).toEqual({ status: 409, body: { code } })
        expect(await store.get(scope, created.approvalId)).toMatchObject({ status: code })
        localFailure = null
        hooks = {}
      }
    }
    expect(sends).toHaveLength(0)
  })

  test('a check that cannot be made is failed_before_send (503), never sent', async () => {
    const { id, revision } = await pending()

    remoteFailure = new ReviewUnavailable('profile_unavailable')
    expect(await service().decide(scope, id, json({ revision, decision: 'allow' }))).toEqual({
      status: 503,
      body: { code: 'failed_before_send' },
    })
    expect(sends).toHaveLength(0)
    expect(await store.get(scope, id)).toMatchObject({ status: 'failed_before_send' })
  })

  test('an unexpected local error before sending is also failed_before_send', async () => {
    const { id, revision } = await pending()

    localFailure = new Error('database down')
    expect((await service().decide(scope, id, json({ revision, decision: 'allow' }))).status).toBe(
      503,
    )
    expect(sends).toHaveLength(0)
  })

  test('a timeout after the provider took the request is unknown, and never retried', async () => {
    const { id, revision } = await pending()

    outcome = 'unknown'
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 200, body: { approvalId: id, status: 'unknown' } })
    expect(sends).toHaveLength(1)
    expect(await store.get(scope, id)).toMatchObject({ status: 'unknown' })
    expect((await service().decide(scope, id, json({ revision, decision: 'allow' }))).status).toBe(
      409,
    )
    expect(sends).toHaveLength(1)
  })

  test('a provider refusal before execution is failed_before_send', async () => {
    const { id, revision } = await pending()

    outcome = 'refused'
    expect(await service().decide(scope, id, json({ revision, decision: 'allow' }))).toEqual({
      status: 503,
      body: { code: 'failed_before_send' },
    })
    expect(sends).toHaveLength(1)
  })

  test('a lost outcome write reports unknown, not sent', async () => {
    const { id, revision } = await pending()

    store.failFinish = true
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result.body).toMatchObject({ status: 'unknown' })
    expect(sends).toHaveLength(1)
  })

  test('an ambiguous claim sends nothing', async () => {
    const { id, revision } = await pending()

    store.failClaim = true
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 503, body: { code: 'decision_unconfirmed' } })
    expect(sends).toHaveLength(0)
  })

  test('a worker past its execution budget never starts sending', async () => {
    const { id, revision } = await pending()

    hooks.afterRemote = () => {
      if (reads.filter((r) => r === 'remote').length === 2) clock += 21_000
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 503, body: { code: 'failed_before_send' } })
    expect(sends).toHaveLength(0)
  })

  test('one deadline covers every check: a read that outlasts it never sends', async () => {
    const { id, revision } = await pending()

    hooks.beforeLocal = (call) => {
      if (call !== 2) return
      clock += 19_970
      hooks.hangRemote = true
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 503, body: { code: 'failed_before_send' } })
    expect(sends).toHaveLength(0)
    expect((await store.get(scope, id))?.reason).toBe('execution_budget')
  })

  test('a review that expires during the checks is not sent, right up to the send', async () => {
    const { id, revision } = await pending()
    const expiresAt = (await store.get(scope, id))!.expiresAt.getTime()

    clock = expiresAt - 1_000
    hooks.beforeLocal = (call) => {
      if (call === 3) clock = expiresAt + 1
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 409, body: { code: 'expired' } })
    expect(sends).toHaveLength(0)
    expect((await store.get(scope, id))?.status).toBe('expired')
  })

  test('the proposing token lapsing during the checks stops the send too', async () => {
    const exp = Math.floor(NOW / 1000) + 300
    const created = await service().propose({
      origin: { ...origin, exp },
      selection: null,
      requestId: 'req-short',
      mail,
    })
    const { revision } = (await store.get(scope, created.approvalId))!

    clock = exp * 1000 - 1_000
    hooks.beforeLocal = (call) => {
      if (call === 3) clock = exp * 1000
    }
    const result = await service().decide(
      scope,
      created.approvalId,
      json({ revision, decision: 'allow' }),
    )

    expect(result).toEqual({ status: 409, body: { code: 'expired' } })
    expect(sends).toHaveLength(0)
  })

  test('a claim slower than the deadline sends nothing; when it lands it is closed unsent', async () => {
    const { id, revision } = await pending()
    const gate = Promise.withResolvers<undefined>()

    store.afterClaim = async () => {
      clock += 19_990
      await gate.promise
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 503, body: { code: 'decision_unconfirmed' } })
    expect(reads.filter((read) => read === 'remote')).toHaveLength(1)
    gate.resolve(undefined)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(sends).toHaveLength(0)
    expect(await store.get(scope, id)).toMatchObject({
      status: 'failed_before_send',
      reason: 'execution_budget',
    })
  })

  test('a claim answered just after the deadline, before any timer fires, sends nothing', async () => {
    const { id, revision } = await pending()

    reads = []
    // The clock passes the deadline while the claim is out, after the wait began.
    store.afterClaim = async () => {
      await Promise.resolve()
      clock += 20_001
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 503, body: { code: 'decision_unconfirmed' } })
    expect(reads).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(sends).toHaveLength(0)
    expect(await store.get(scope, id)).toMatchObject({
      status: 'failed_before_send',
      reason: 'execution_budget',
    })
  })

  test('a check answered just after the deadline sends nothing and reads no further', async () => {
    const { id, revision } = await pending()

    reads = []
    hooks.afterRemote = () => {
      clock += 20_001
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 503, body: { code: 'failed_before_send' } })
    expect(reads).toEqual(['local', 'remote'])
    expect(sends).toHaveLength(0)
    expect((await store.get(scope, id))?.reason).toBe('execution_budget')
  })

  test('a slow claim of a review that lapsed meanwhile is recorded expired', async () => {
    const { id, revision } = await pending()
    const expiresAt = (await store.get(scope, id))!.expiresAt.getTime()
    const gate = Promise.withResolvers<undefined>()

    clock = expiresAt - 5_000
    store.afterClaim = async () => {
      clock += 19_990
      await gate.promise
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 503, body: { code: 'decision_unconfirmed' } })
    gate.resolve(undefined)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(sends).toHaveLength(0)
    expect((await store.get(scope, id))?.status).toBe('expired')
  })

  test('the proposing token found expired at the last check ends expired, not stale', async () => {
    const { id, revision } = await pending()

    hooks.beforeLocal = (call) => {
      if (call === 3) localFailure = new ReviewChanged('origin_expired')
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result).toEqual({ status: 409, body: { code: 'expired' } })
    expect(sends).toHaveLength(0)
    expect((await store.get(scope, id))?.status).toBe('expired')
  })

  test('an attempt the sweep already gave up on never sends', async () => {
    const { id, revision } = await pending()

    hooks.afterRemote = () => {
      if (reads.filter((r) => r === 'remote').length === 2) store.forceStatus(id, 'unknown')
    }
    const result = await service().decide(scope, id, json({ revision, decision: 'allow' }))

    expect(result.status).toBe(409)
    expect(sends).toHaveLength(0)
  })
})

describe('Gmail review provenance preservation and request idempotency (MEP-900)', () => {
  const stamp = '---\nTriggered automatically via Mexerica bot "bot:session-1" (trigger)'

  test('validates raw body before stamping (bare CR rejected) and keeps requestHash idempotent across stamp changes', async () => {
    const svc = service()

    await expect(
      svc.propose({
        origin,
        selection: null,
        requestId: 'req-bare-cr',
        mail: { to: 'ana@example.test', subject: 'Oi', body: 'Texto\r' },
        provenanceStamp: stamp,
      }),
    ).rejects.toMatchObject({ status: 422, code: 'invalid_field' })

    const first = await svc.propose({
      origin,
      selection: null,
      requestId: 'req-idem',
      mail: { to: 'ana@example.test', subject: 'Oi', body: 'Corpo original' },
      provenanceStamp: stamp,
    })
    const replay = await svc.propose({
      origin,
      selection: null,
      requestId: 'req-idem',
      mail: { to: 'ana@example.test', subject: 'Oi', body: 'Corpo original' },
      provenanceStamp: '---\nTriggered automatically via Mexerica bot "bot:session-1" (webhook)',
    })

    expect(replay).toEqual(first)
  })

  test('keeps editable body separate from provenanceStamp, seals stamp at rest, and appends it on allow and edit_allow', async () => {
    const svc = service()
    const created = await svc.propose({
      origin,
      selection: null,
      requestId: 'req-edit-stamp',
      mail: { to: 'ana@example.test', subject: 'Relatório', body: 'Rascunho' },
      provenanceStamp: stamp,
    })
    const stored = (await store.get(scope, created.approvalId))!

    // Editable body stays clean for Desktop UI; provenanceStamp is stored separately.
    expect(stored.content?.body).toBe('Rascunho')
    expect(stored.provenanceStamp).toBe(stamp)

    // Sealing hides BOTH content and provenanceStamp (requester identity) from stored document bytes.
    const sealedDoc = sealContent(stored, testReviewSealer)
    const serialized = JSON.stringify(sealedDoc)

    expect(serialized).not.toContain('Rascunho')
    expect(serialized).not.toContain('provenanceStamp')
    expect(serialized).not.toContain('bot:session-1')
    expect(openContent(sealedDoc, testReviewSealer).provenanceStamp).toBe(stamp)

    // Legacy v1 client without provenanceFooter capability cannot approve stamped proposals.
    const refused = await svc.decide(
      scope,
      created.approvalId,
      json({ revision: stored.revision, decision: 'allow' }),
    )

    expect(refused).toEqual({ status: 409, body: { code: 'client_upgrade_required' } })
    expect(sends).toHaveLength(0)

    // Owner edits the message (without touching the immutable footer) — server appends it before send.
    const decided = await svc.decide(
      scope,
      created.approvalId,
      json({
        revision: stored.revision,
        decision: 'edit_allow',
        edit: { subject: 'Relatório final', body: 'Texto editado pelo dono' },
      }),
      { supportsProvenanceFooter: true },
    )

    expect(decided).toEqual({
      status: 200,
      body: { approvalId: created.approvalId, status: 'sent' },
    })
    expect(sends).toHaveLength(1)
    const sentPayload = JSON.parse(sends[0]!.body) as {
      arguments: { subject: string; body: string }
    }

    expect(sentPayload.arguments.subject).toBe('Relatório final')
    expect(sentPayload.arguments.body).toBe(`Texto editado pelo dono\n\n${stamp}`)

    // Plain allow also appends provenanceStamp on send when client supports the footer.
    const second = await svc.propose({
      origin,
      selection: null,
      requestId: 'req-allow-stamp',
      mail: { to: 'ana@example.test', subject: 'Oi', body: 'Corpo direto' },
      provenanceStamp: stamp,
    })
    const storedSecond = (await store.get(scope, second.approvalId))!
    const allowed = await svc.decide(
      scope,
      second.approvalId,
      json({ revision: storedSecond.revision, decision: 'allow' }),
      { supportsProvenanceFooter: true },
    )

    expect(allowed).toEqual({
      status: 200,
      body: { approvalId: second.approvalId, status: 'sent' },
    })
    const sentSecond = JSON.parse(sends[1]!.body) as { arguments: { body: string } }

    expect(sentSecond.arguments.body).toBe(`Corpo direto\n\n${stamp}`)
  })
})

test('the proposed address fixes the source, even on replay, edits and approval', async () => {
  const observed = { message: false, outside: 'mail' } as const
  const input = { origin, selection: null, requestId: 'source', mail }
  let checked = 0
  const api = service(async (owner, to) => {
    expect(owner).toEqual(origin)
    expect(to).toBe(mail.to)
    checked++

    return observed
  })
  const { approvalId } = await api.propose(input)
  const row = (await store.get(scope, approvalId))!

  expect(row.recipientSource).toEqual(observed)
  expect(await api.propose(input)).toMatchObject({ approvalId })
  expect(checked).toBe(1)
  const answer = await api.decide(
    scope,
    approvalId,
    json({
      revision: row.revision,
      decision: 'edit_allow',
      edit: { subject: 'New', body: 'New' },
    }),
  )

  expect(answer.status).toBe(200)
  expect(sends).toHaveLength(1)
  expect(sends[0]!.body).toContain(mail.to)
  expect(sends[0]!.body).not.toContain('recipientSource')
})

test('a changed address or its changed evidence invalidates approval', async () => {
  for (const what of ['address', 'evidence']) {
    const api = service(async () => ({ message: true }))
    const { approvalId } = await api.propose({ origin, selection: null, requestId: what, mail })
    const row = store.rows.get(approvalId)!

    if (what === 'address') row.content!.to = 'other@example.test'
    else row.recipientSource = { message: false, outside: 'file' }
    expect(
      await api.decide(scope, approvalId, json({ revision: row.revision, decision: 'allow' })),
    ).toMatchObject({ status: 409, body: { code: 'stale' } })
  }
  expect(sends).toHaveLength(0)
})
