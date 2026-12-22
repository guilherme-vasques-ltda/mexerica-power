import { describe, expect, test } from 'bun:test'

import { systemSender } from '@/lib/agent/message-metadata'

import { internalFire, readsDeliveryStands } from './delivery'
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

  test('a delivery made for someone else than the Trigger’s owner is dropped', async () => {
    expect(await readsDeliveryStands(TRIGGER, CHAT, stamp, depsOf({}), true, 'someone-else')).toBe(
      false,
    )
    expect(await readsDeliveryStands(TRIGGER, CHAT, stamp, depsOf({}), true, OWNER)).toBe(true)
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

describe('what counts as the Trigger’s own, internal fire', () => {
  const fire = (extra: Record<string, unknown> = {}) =>
    ({
      id: 'm',
      source: 'agent.resource',
      renderedText: 'fire',
      scheduledTriggerId: TRIGGER,
      gateConsent: stamp,
      metadata: systemSender(`trigger:${TRIGGER}`, 'Daily', '/t'),
      ...extra,
    }) as never
  const task = { sessionId: CHAT }
  const ok = (message = fire(), target: object = task, session = CHAT) =>
    internalFire(message, TRIGGER, target as never, session)

  test('is the Trigger’s fire for its own app Task and nothing else', () => {
    expect(ok()).toBe(true)
  })

  test.each([
    ['another Trigger’s fire', { scheduledTriggerId: 'other' }],
    ['a channel’s wake', { metadata: systemSender('channel:abc', 'Chat', '/c') }],
    ['an answer to a question', { answers: { questionId: 'q' } }],
    ['a message that speaks in a channel', { speaksIn: ['channel-1'] }],
    ['a thread message', { source: 'agent.thread' }],
    [
      'a Bot topic relay',
      {
        metadata: {
          ...systemSender(`trigger:${TRIGGER}`, 'D', '/t'),
          botTopicRelay: { kind: 'x' },
        },
      },
    ],
    [
      'one that names another conversation',
      { metadata: { ...systemSender(`trigger:${TRIGGER}`, 'D', '/t'), sourceSessionId: 'other' } },
    ],
    [
      'one that carries a channel post',
      { metadata: { ...systemSender(`trigger:${TRIGGER}`, 'D', '/t'), channelPost: {} } },
    ],
  ])('%s is not', (_name, extra) => {
    expect(ok(fire(extra))).toBe(false)
  })

  test.each([
    ['a chat', { sessionId: CHAT, kind: 'channel' }],
    ['an outside chat', { sessionId: CHAT, external: 'slack' }],
    ['a Bot topic', { sessionId: CHAT, botTopicOf: 'bot' }],
    ['another conversation than the one it was checked for', { sessionId: 'other' }],
  ])('a fire for %s is not', (_name, target) => {
    expect(ok(fire(), target)).toBe(false)
  })
})
