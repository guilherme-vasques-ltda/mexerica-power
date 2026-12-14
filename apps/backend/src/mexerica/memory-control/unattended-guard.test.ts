import { describe, expect, test } from 'bun:test'

import {
  guardMemoryChange,
  memoryTurnOf,
  ownerOfRecord,
  refuseOwnerLockedTarget,
} from './unattended-guard'

describe('who is at the turn (MEP-716)', () => {
  test('only a person’s own turn is attended; a trigger, a delegation or an unknown turn is not', () => {
    expect(memoryTurnOf({ origin: 'user', human: true })).toBe('attended')
    expect(memoryTurnOf({ origin: 'user', human: false })).toBe('unattended')
    expect(memoryTurnOf({ origin: 'user' })).toBe('unattended')
    expect(memoryTurnOf({ origin: 'trigger', human: true })).toBe('unattended')
    expect(memoryTurnOf({})).toBe('unattended')
  })

  test('what the owner wrote or approved belongs to the owner', () => {
    expect(ownerOfRecord({ origin: 'human' })).toBe('user')
    expect(ownerOfRecord({ origin: 'review' })).toBe('user')
    expect(ownerOfRecord({ origin: 'saved' })).toBe('bot')
    expect(ownerOfRecord({ origin: 'legacy' })).toBe('bot')
    expect(ownerOfRecord({})).toBe('bot')
  })
})

describe('an unattended turn never writes memory directly', () => {
  test('writing or deleting is refused and points to a proposal; proposing stays open', () => {
    for (const action of ['write', 'delete'] as const) {
      const verdict = guardMemoryChange({ turn: 'unattended', action })

      expect(verdict.allow).toBe(false)
      if (!verdict.allow) expect(verdict.reason).toMatch(/propos/i)
    }
    expect(guardMemoryChange({ turn: 'unattended', action: 'propose' })).toEqual({ allow: true })
  })

  test('an attended turn writes a Bot’s own memory as before', () => {
    expect(guardMemoryChange({ turn: 'attended', action: 'write' })).toEqual({ allow: true })
    expect(guardMemoryChange({ turn: 'attended', action: 'delete', targetOwner: 'bot' })).toEqual({
      allow: true,
    })
  })
})

describe('a Bot never changes what the owner wrote', () => {
  test('changing or deleting an owner item is refused, attended or not', () => {
    for (const turn of ['attended', 'unattended'] as const)
      for (const action of ['write', 'delete'] as const) {
        const verdict = guardMemoryChange({ turn, action, targetOwner: 'user' })

        expect(verdict.allow).toBe(false)
        if (!verdict.allow) expect(verdict.reason).toMatch(/owner/i)
      }
  })

  test('the memory a save would replace is refused when it is the owner’s', () => {
    expect(refuseOwnerLockedTarget({ origin: 'human' })).toMatchObject({ ok: false })
    expect(refuseOwnerLockedTarget({ origin: 'saved' })).toBeNull()
    expect(refuseOwnerLockedTarget(null)).toBeNull()
  })
})
