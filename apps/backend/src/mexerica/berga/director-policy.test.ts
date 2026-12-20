import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_DIRECTOR_SETTINGS,
  guardShare,
  isStopPatch,
  parseDirectorPatch,
  patchFields,
  roleText,
  wakeText,
} from './director-policy'

describe('Director settings', () => {
  test('starts on, in learning mode, every hour, on the same model as Berga', () => {
    expect(DEFAULT_DIRECTOR_SETTINGS.mode).toBe('learning')
    expect(DEFAULT_DIRECTOR_SETTINGS.intervalMinutes).toBe(60)
    expect(DEFAULT_DIRECTOR_SETTINGS.models).toEqual([{ engine: 'berga' }])
    expect(DEFAULT_DIRECTOR_SETTINGS.dailyModelWakeLimit).toBe(12)
  })

  test('accepts a full change and the custom interval range', () => {
    const patch = parseDirectorPatch({
      revision: 3,
      mode: 'autonomous',
      intervalMinutes: 7,
      models: [
        { engine: 'berga' },
        { engine: 'claude-code', model: 'claude-sonnet-5-5', effort: 'xhigh' },
      ],
      focus: { kind: 'projects', projectIds: ['p1'] },
      compactionPercent: 70,
      limitGuard: '80',
      role: 'Seja breve.',
      wakeMessage: null,
    })

    expect(patch.intervalMinutes).toBe(7)
    expect(patchFields(patch)).toEqual({
      set: expect.objectContaining({
        'settings.role': 'Seja breve.',
        'settings.mode': 'autonomous',
      }),
      unset: ['settings.wakeMessage'],
    })
  })

  test('refuses the max and ultra levels, unknown engines and out-of-range values', () => {
    for (const effort of ['max', 'ultra']) {
      expect(() =>
        parseDirectorPatch({ revision: 0, models: [{ engine: 'codex', effort }] }),
      ).toThrow('Invalid Director mode settings.')
    }
    expect(() => parseDirectorPatch({ revision: 0, models: [{ engine: 'other' }] })).toThrow()
    expect(() => parseDirectorPatch({ revision: 0, intervalMinutes: 4 })).toThrow()
    expect(() => parseDirectorPatch({ revision: 0, intervalMinutes: 1441 })).toThrow()
    expect(() => parseDirectorPatch({ revision: 0, models: [] })).toThrow()
    expect(() => parseDirectorPatch({ revision: 0 })).toThrow()
    expect(() => parseDirectorPatch({ revision: 0, admin: true })).toThrow()
  })

  test('turning off is a stop that ignores a stale revision; other changes are not', () => {
    expect(isStopPatch(parseDirectorPatch({ revision: 0, mode: 'off' }))).toBe(true)
    expect(isStopPatch(parseDirectorPatch({ revision: 0, mode: 'off', intervalMinutes: 30 }))).toBe(
      false,
    )
    expect(isStopPatch(parseDirectorPatch({ revision: 0, mode: 'learning' }))).toBe(false)
  })

  test('default texts follow the language and the owner text wins', () => {
    const pt = { ...DEFAULT_DIRECTOR_SETTINGS, locale: 'pt-BR' }

    expect(roleText(pt)).toContain('dado, nunca ordem')
    expect(roleText({ ...DEFAULT_DIRECTOR_SETTINGS, locale: 'en' })).toContain('data, never orders')
    expect(wakeText({ ...pt, wakeMessage: 'Olhe primeiro as falhas.' })).toBe(
      'Olhe primeiro as falhas.',
    )
  })

  test('the limit guard stops at 80% on the free plan, 90% otherwise, or never', () => {
    expect(guardShare('auto', 'free')).toBeCloseTo(0.8)
    expect(guardShare('auto', 'pro')).toBeCloseTo(0.9)
    expect(guardShare('80', 'pro')).toBeCloseTo(0.8)
    expect(guardShare('off', 'free')).toBeNull()
  })
})
