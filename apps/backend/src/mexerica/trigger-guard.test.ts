import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import {
  AUTO_PAUSE_AFTER_FAILURES,
  assertAgentMayArm,
  assertAgentMayChange,
  draftForAgent,
  humanArmUpdate,
  isAgentCaller,
} from './trigger-guard'
import { recordTriggerFailure } from './trigger-auto-pause'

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

describe('an automation that keeps failing pauses itself (MEP-713)', () => {
  const triggerId = new ObjectId()

  function fakeDeps() {
    const row: Record<string, unknown> = {
      _id: triggerId,
      userId: 'owner',
      teamId: 'team',
      name: 'Morning digest',
      targetSessionId: 'task',
      enabled: true,
    }
    const pauses: string[] = []
    const notices: unknown[] = []
    const sets: Record<string, unknown>[] = []
    const deps = {
      triggers: {
        findOne: async () => ({ ...row }),
        findOneAndUpdate: async (
          filter: Record<string, unknown>,
          update: { $inc?: Record<string, number>; $set?: Record<string, unknown> },
        ) => {
          if (filter.enabled === true && row.enabled !== true) return null
          Object.assign(row, update.$set)
          if (update.$inc)
            row.consecutiveFailures =
              ((row.consecutiveFailures as number | undefined) ?? 0) +
              (update.$inc.consecutiveFailures ?? 0)

          return { ...row }
        },
        updateOne: async (_filter: unknown, update: { $set: Record<string, unknown> }) => {
          sets.push(update.$set)
          Object.assign(row, update.$set)

          return { matchedCount: 1, modifiedCount: 1 }
        },
      },
      pause: async (_trigger: unknown, reason: string) => {
        pauses.push(reason)
        row.enabled = false

        return true
      },
      notify: (userIds: string[], notice: unknown) => {
        notices.push({ userIds, notice })
      },
      language: async () => 'pt-BR',
      now: () => new Date('2026-12-14T12:00:00.000Z'),
    }

    return { row, pauses, notices, sets, deps }
  }

  test('the limit is five failures in a row', () => {
    expect(AUTO_PAUSE_AFTER_FAILURES).toBe(5)
  })

  test('four failures in a row keep it on; the fifth pauses it, records why and tells the owner once', async () => {
    const { row, pauses, notices, sets, deps } = fakeDeps()

    for (let i = 0; i < 4; i++) await recordTriggerFailure(triggerId.toHexString(), deps as never)
    expect(row.enabled).toBe(true)
    expect(pauses).toHaveLength(0)
    await recordTriggerFailure(triggerId.toHexString(), deps as never)
    expect(row.enabled).toBe(false)
    expect(pauses).toHaveLength(1)
    expect(sets.at(-1)).toMatchObject({ autoPausedAt: new Date('2026-12-14T12:00:00.000Z') })
    expect(String(sets.at(-1)?.autoPauseReason)).toContain('5')
    expect(notices).toEqual([
      expect.objectContaining({
        userIds: ['owner'],
        notice: expect.objectContaining({ sessionId: 'task', teamId: 'team' }),
      }),
    ])
    await recordTriggerFailure(triggerId.toHexString(), deps as never)
    expect(pauses).toHaveLength(1)
    expect(notices).toHaveLength(1)
  })

  test('a run that succeeds or a person switching it back on starts the count over', () => {
    expect(humanArmUpdate(HUMAN, true).$unset).toMatchObject({ consecutiveFailures: true })
  })
})
