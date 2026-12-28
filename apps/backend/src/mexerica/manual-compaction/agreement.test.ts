import { afterAll, expect, test } from 'bun:test'

import { config } from '@/config'

import { askRenewal, renewalAgreed, renewalSession } from './agreement'

import type { AgentConversation } from '@/lib/agent/db'

const saved = config.auth.jwtSecret

Object.assign(config.auth, { jwtSecret: 'fixture' })
afterAll(() => {
  Object.assign(config.auth, { jwtSecret: saved })
})

const session = (over: Partial<AgentConversation> = {}) =>
  ({
    sessionId: 'bot',
    userId: 'owner',
    claudeCodePreview: { openabSessionId: 'inner', runtimeUrl: 'ws://runtime.invalid/acp' },
    ...over,
  }) as AgentConversation

const NOW = 1_000_000

test('a yes covers the session it was asked about, for ten minutes', () => {
  const token = askRenewal(session(), NOW)

  expect(renewalSession(token)).toBe('bot')
  expect(renewalAgreed(token, session(), NOW + 9 * 60_000)).toBe(true)
  expect(renewalAgreed(token, session(), NOW + 10 * 60_000)).toBe(false)
})

test('a yes is worth nothing for another session, owner or AI session', () => {
  const token = askRenewal(session(), NOW)
  const inner = { openabSessionId: 'next', runtimeUrl: 'ws://runtime.invalid/acp' }

  for (const other of [
    { sessionId: 'other' },
    { userId: 'guest' },
    { claudeCodePreview: inner },
    { claudeCodePreview: undefined },
  ])
    expect(renewalAgreed(token, session(other), NOW)).toBe(false)
})

test('a made up or changed yes is refused', () => {
  const [prefix, subject, signature] = askRenewal(session(), NOW).split('.') as [
    string,
    string,
    string,
  ]
  const forged = Buffer.from(JSON.stringify(['bot', 'owner', 'inner', NOW * 9])).toString(
    'base64url',
  )

  for (const token of [
    undefined,
    '',
    'bot',
    'true',
    `${prefix}.${subject}`,
    `${prefix}.${subject}.${signature}.x`,
    `${prefix}.${forged}.${signature}`,
    `other.${subject}.${signature}`,
  ])
    expect(renewalAgreed(token, session(), NOW)).toBe(false)
  expect(renewalSession('bot')).toBeUndefined()
  expect(renewalSession('a.!!.c')).toBeUndefined()
})
