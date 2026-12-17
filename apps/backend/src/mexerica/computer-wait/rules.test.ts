import { describe, expect, test } from 'bun:test'

import { withinOfflineGrace } from '@/lib/agent/turn-offline'

import { crossesComputerWait, requestedComputerWait } from './rules'
import { computerWaitRecheckAt } from './transitions'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const message = (id: string, held = false): PendingUserMessage => ({
  id,
  source: 'app',
  renderedText: id,
  receivedAt: new Date().toISOString(),
  ...(held ? { computerWait: { waitId: `w-${id}`, expiresAt: new Date().toISOString() } } : {}),
})

describe('a held send keeps its place in the queue', () => {
  const queue = [message('a'), message('w', true), message('b'), message('c')]

  test('moving it, or carrying another past it, is refused', () => {
    expect(crossesComputerWait(queue, [1, 2])).toBe(true)
    expect(crossesComputerWait(queue, [0, 2])).toBe(true)
    expect(crossesComputerWait(queue, [0, 3])).toBe(true)
  })

  test('changes that stay on one side of it, or none, are not', () => {
    expect(crossesComputerWait(queue, [2, 3])).toBe(false)
    expect(crossesComputerWait(queue, [])).toBe(false)
    expect(crossesComputerWait([message('a'), message('b')], [0, 1])).toBe(false)
  })
})

describe('the opt-in a send carries', () => {
  test('absent is no wait; a valid intent is read', () => {
    expect(requestedComputerWait(undefined)).toBeUndefined()
    expect(requestedComputerWait(null)).toBeUndefined()
    expect(requestedComputerWait({ intentId: 'intent-1_A' })).toBe('intent-1_A')
  })

  test('a malformed one is refused, never silently ignored', () => {
    for (const value of [
      {},
      { intentId: '' },
      { intentId: 'a b' },
      { intentId: 'x'.repeat(129) },
      'yes',
    ])
      expect(() => requestedComputerWait(value)).toThrow()
  })
})

describe('the grace a send waits on its computer', () => {
  test('an ordinary send keeps the short grace', () => {
    const old = new Date(Date.now() - 10 * 60_000).toISOString()

    expect(withinOfflineGrace({ ...message('a'), offlineSince: new Date().toISOString() })).toBe(
      true,
    )
    expect(withinOfflineGrace({ ...message('a'), offlineSince: old })).toBe(false)
  })

  test('a held send waits until its own deadline, however long it has been offline', () => {
    const held = (expiresInMs: number): PendingUserMessage => ({
      ...message('w'),
      offlineSince: new Date(Date.now() - 12 * 60 * 60_000).toISOString(),
      computerWait: { waitId: 'w', expiresAt: new Date(Date.now() + expiresInMs).toISOString() },
    })

    expect(withinOfflineGrace(held(60_000))).toBe(true)
    expect(withinOfflineGrace(held(0))).toBe(false)
    expect(withinOfflineGrace(held(-1))).toBe(false)
  })

  test('it looks again within a minute, never after its deadline', () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z')
    const wait = (inMs: number) => ({ waitId: 'w', expiresAt: new Date(now + inMs).toISOString() })

    expect(computerWaitRecheckAt(wait(60 * 60_000), now)).toBe('2026-12-15T12:01:00.000Z')
    expect(computerWaitRecheckAt(wait(10_000), now)).toBe('2026-12-15T12:00:10.000Z')
  })
})
