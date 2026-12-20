import { describe, expect, test } from 'bun:test'

import {
  cardFreeDirectorCall,
  directorLessonsInput,
  DIRECTOR_LESSONS_TOOL as LESSONS,
  DIRECTOR_SETTINGS_TOOL as SETTINGS,
} from './director-tools-input'

const id = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'
const lesson = { scope: 'general', words: 'sobe isso', meaning: 'publicar a versão no site' }

describe('Director tools in the private chat', () => {
  test('reading or changing the owner’s own settings needs no card', () => {
    expect(cardFreeDirectorCall(SETTINGS, {})).toBe(true)
    expect(cardFreeDirectorCall(SETTINGS, { label: 'Ver', changes: { intervalMinutes: 30 } })).toBe(
      true,
    )
    expect(cardFreeDirectorCall(SETTINGS, { changes: { role: null, mode: 'off' } })).toBe(true)
  })

  test('a change the window would refuse is not let through', () => {
    for (const changes of [
      { models: [{ engine: 'codex', effort: 'max' }] },
      { intervalMinutes: 1 },
      { revision: 3, mode: 'off' },
      { locale: 'en' },
      { anything: true },
    ])
      expect(cardFreeDirectorCall(SETTINGS, { changes })).toBe(false)
    expect(cardFreeDirectorCall(SETTINGS, { other: 1 })).toBe(false)
    expect(cardFreeDirectorCall(SETTINGS, null)).toBe(false)
  })

  test('listing, teaching and editing lessons need no card', () => {
    expect(cardFreeDirectorCall(LESSONS, { action: 'list' })).toBe(true)
    expect(cardFreeDirectorCall(LESSONS, { action: 'teach', lesson })).toBe(true)
    expect(
      cardFreeDirectorCall(LESSONS, {
        action: 'teach',
        lesson: {
          ...lesson,
          evidence: 'Owner corrected Berga during deploy #12',
          confidence: 'high',
          confounded: false,
        },
      }),
    ).toBe(true)
    expect(
      cardFreeDirectorCall(LESSONS, {
        action: 'edit',
        id,
        lesson: { meaning: 'outra coisa aqui' },
      }),
    ).toBe(true)
    expect(
      cardFreeDirectorCall(LESSONS, {
        action: 'edit',
        id,
        lesson: { evidence: null, confidence: null, confounded: null },
      }),
    ).toBe(true)
  })

  test('a lesson call with the wrong pieces, or a removal, is not let through', () => {
    for (const input of [
      { action: 'list', id },
      { action: 'teach' },
      { action: 'teach', id, lesson },
      { action: 'teach', lesson: { ...lesson, evidence: '   ' } },
      { action: 'teach', lesson: { ...lesson, evidence: 'x'.repeat(501) } },
      { action: 'teach', lesson: { ...lesson, evidence: null } },
      { action: 'teach', lesson: { ...lesson, confidence: 'certain' } },
      { action: 'teach', lesson: { ...lesson, confidence: null } },
      { action: 'teach', lesson: { ...lesson, confounded: 'yes' } },
      { action: 'teach', lesson: { ...lesson, confounded: null } },
      { action: 'edit', id },
      { action: 'edit', id, lesson: {} },
      { action: 'edit', id, lesson: { evidence: '   ' } },
      { action: 'edit', id, lesson: { confidence: 'unknown' } },
      { action: 'edit', lesson },
      { action: 'teach', lesson: { ...lesson, extra: 1 } },
      { action: 'edit', id: 'not-a-uuid', lesson },
      { action: 'drop', id },
      { action: 'remove', id },
    ])
      expect(cardFreeDirectorCall(LESSONS, input)).toBe(false)
  })

  test('no other tool is let through by this check', () => {
    expect(cardFreeDirectorCall('berga_delegate', {})).toBe(false)
  })
  test('the chat tool cannot remove a lesson at all; only the window removes', () => {
    expect(directorLessonsInput.safeParse({ action: 'remove', id }).success).toBe(false)
  })
})
