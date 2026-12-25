import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import {
  assertAgentMayArm,
  assertAgentMayChange,
  draftForAgent,
  humanArmUpdate,
  isAgentCaller,
} from './trigger-guard'

const HUMAN = { userId: 'owner', teamId: 'team' }
const BOT = { userId: 'owner', teamId: 'team', sessionId: 'bot-session' }

const code = (work: () => unknown) => {
  try {
    work()
  } catch (error) {
    return error instanceof AppError ? `${error.status} ${error.code}` : String(error)
  }

  return 'ok'
}

describe('who is asking', () => {
  test('a call made from a conversation is a Bot tool; the app and internal callers are not', () => {
    expect(isAgentCaller(BOT)).toBe(true)
    expect(isAgentCaller(HUMAN)).toBe(false)
    expect(isAgentCaller('owner')).toBe(false)
  })
})

describe('Bots only draft automations (MEP-713)', () => {
  test('a Bot creates a draft that is off, whatever it asked for', () => {
    expect(draftForAgent({ name: 'x', enabled: true }, BOT) as unknown).toEqual({
      name: 'x',
      enabled: false,
      lifecycle: 'draft',
    })
    expect(draftForAgent({ name: 'x' }, BOT) as unknown).toEqual({
      name: 'x',
      enabled: false,
      lifecycle: 'draft',
    })
  })

  test('a person creates as before', () => {
    expect(draftForAgent({ name: 'x', enabled: true }, HUMAN)).toEqual({ name: 'x', enabled: true })
    expect(draftForAgent({ name: 'x' }, 'owner')).toEqual({ name: 'x' })
  })

  test('a Bot may never switch an automation on', () => {
    expect(code(() => assertAgentMayArm(BOT, { enabled: true }))).toBe(
      '403 trigger_arm_needs_owner',
    )
    expect(code(() => assertAgentMayArm(BOT, { enabled: false }))).toBe('ok')
    expect(code(() => assertAgentMayArm(BOT, { name: 'y' }))).toBe('ok')
    expect(code(() => assertAgentMayArm(HUMAN, { enabled: true }))).toBe('ok')
  })

  test('an armed automation is read only for Bots, legacy rows included', () => {
    for (const trigger of [{ lifecycle: 'armed' }, {}, { enabled: false }]) {
      expect(code(() => assertAgentMayChange(trigger, BOT, 'manage'))).toBe(
        '403 trigger_armed_read_only',
      )
      expect(code(() => assertAgentMayChange(trigger, BOT, 'delete'))).toBe(
        '403 trigger_armed_read_only',
      )
      expect(code(() => assertAgentMayChange(trigger, BOT, 'read'))).toBe('ok')
      expect(code(() => assertAgentMayChange(trigger, HUMAN, 'manage'))).toBe('ok')
    }
  })

  test('a Bot may keep editing its own draft', () => {
    expect(code(() => assertAgentMayChange({ lifecycle: 'draft' }, BOT, 'manage'))).toBe('ok')
    expect(code(() => assertAgentMayChange({ lifecycle: 'draft' }, BOT, 'delete'))).toBe('ok')
  })

  test('a person switching an automation on arms it and clears any run of failures', () => {
    expect(humanArmUpdate(HUMAN, true)).toEqual({
      $set: { lifecycle: 'armed' },
      $unset: {
        consecutiveFailures: true,
        failingSince: true,
        autoPausedAt: true,
        autoPauseReason: true,
      },
    })
    expect(humanArmUpdate(HUMAN, false)).toEqual({ $set: {}, $unset: {} })
    expect(humanArmUpdate(BOT, true)).toEqual({ $set: {}, $unset: {} })
  })
})
