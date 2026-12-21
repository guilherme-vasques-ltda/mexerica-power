import { describe, expect, test } from 'bun:test'

import { readsDeliveryStands } from './delivery'
import { consentStampOf } from './state'

import type { LiveSource } from './source'
import type { ReadsGate } from './types'

const OWNER = '65f000000000000000000001'
const TEAM = '65f0000000000000000000aa'
const TRIGGER = '65f0000000000000000000bb'
const CHAT = 'chat-1'
const approvedAt = new Date('2026-12-21T10:00:00.000Z')

const gateOf = (extra: Partial<ReadsGate> = {}): ReadsGate => ({
  kind: 'reads',
  steps: [{ op: 'conversation_new_messages', sessionId: 'chat-2' }],
  ownerConsent: { approvedBy: OWNER, approvedAt },
  ...extra,
})

function depsOf(
  live: Partial<LiveSource> | null,
  over: { member?: boolean; privateTo?: boolean } = {},
) {
  const source: LiveSource | null = live
    ? { userId: OWNER, teamId: TEAM, gate: gateOf(), targetSessionId: CHAT, ...live }
    : null

  return {
    loadSource: () => Promise.resolve(source),
    isMember: () => Promise.resolve(over.member ?? true),
    destinationPrivate: () => Promise.resolve(over.privateTo ?? true),
  }
}

const stamp = consentStampOf(gateOf())
const stands = (deps: ReturnType<typeof depsOf>, consent = stamp, session = CHAT, enabled = true) =>
  readsDeliveryStands(TRIGGER, session, consent, deps, enabled)

describe('a delivery a reads check let through, checked again before it runs', () => {
  test('stands while the consent, the team and the private destination are as they were', async () => {
    expect(await stands(depsOf({}))).toBe(true)
  })

  test('a consent taken back while the delivery waits drops it', async () => {
    const revoked = gateOf({
      ownerConsent: { approvedBy: OWNER, approvedAt, revokedAt: new Date() },
    })

    expect(await stands(depsOf({ gate: revoked }))).toBe(false)
  })

  test('a gate saved again with a new consent drops the delivery made under the old one', async () => {
    const again = gateOf({
      ownerConsent: { approvedBy: OWNER, approvedAt: new Date(approvedAt.getTime() + 1) },
    })

    expect(await stands(depsOf({ gate: again }))).toBe(false)
  })

  test('a destination that others can read now drops it', async () => {
    expect(await stands(depsOf({}, { privateTo: false }))).toBe(false)
  })

  test('a Trigger that now wakes another conversation, or none, drops it', async () => {
    expect(await stands(depsOf({ targetSessionId: 'chat-9' }))).toBe(false)
    expect(await stands(depsOf({ targetSessionId: undefined }))).toBe(false)
  })

  test('an owner who left the team, a removed Trigger and a switched-off area drop it', async () => {
    expect(await stands(depsOf({}, { member: false }))).toBe(false)
    expect(await stands(depsOf(null))).toBe(false)
    expect(await stands(depsOf({}), stamp, CHAT, false)).toBe(false)
  })
})
