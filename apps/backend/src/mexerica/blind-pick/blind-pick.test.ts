import { describe, expect, test } from 'bun:test'

import {
  BLIND_PICK_CRITERIA,
  BLIND_PICK_MAX_CANDIDATE_TEXT,
  assignBlindIds,
  blindPickView,
  createBlindPick,
  pickBlindOption,
} from './blind-pick'

import type { BlindPickChecks } from './blind-pick'

const actor = { teamId: 'team-1', userId: 'user-1' }
const now = new Date('2026-12-19T12:00:00.000Z')
const later = new Date('2026-12-19T12:05:00.000Z')

const allTrueChecks: BlindPickChecks = {
  complete: true,
  format: true,
  grounded: true,
  numbers: true,
  ready: true,
  clean: true,
}

const baseInput = {
  sourceSessionId: 'session-root',
  promptSummary: 'Quarterly close report',
  candidates: [
    { sessionId: 'session-alpha', text: 'First attempt output', label: 'Model Alpha Draft' },
    { sessionId: 'session-beta', text: 'Second attempt output', label: 'Model Beta Draft' },
  ] as [
    { sessionId: string; text: string; label: string },
    { sessionId: string; text: string; label: string },
  ],
}

describe('assignBlindIds', () => {
  test('shuffles candidates symmetrically based on flip bit', () => {
    const straight = assignBlindIds(baseInput.candidates, 0)
    const flipped = assignBlindIds(baseInput.candidates, 1)

    expect(straight.map((o) => o.optionId)).toEqual(['A', 'B'])
    expect(straight[0].sessionId).toBe('session-alpha')
    expect(straight[1].sessionId).toBe('session-beta')

    expect(flipped.map((o) => o.optionId)).toEqual(['A', 'B'])
    expect(flipped[0].sessionId).toBe('session-beta')
    expect(flipped[1].sessionId).toBe('session-alpha')
  })
})

describe('createBlindPick & blindPickView', () => {
  test('rejects identical candidate sessionIds with 400', () => {
    expect(() =>
      createBlindPick(
        actor,
        {
          sourceSessionId: 'session-root',
          candidates: [
            { sessionId: 'same-id', text: 'One' },
            { sessionId: 'same-id', text: 'Two' },
          ],
        },
        now,
      ),
    ).toThrow(/two different attempts/i)
  })

  test('rejects candidate text beyond the character limit', () => {
    expect(() =>
      createBlindPick(
        actor,
        {
          sourceSessionId: 'session-root',
          candidates: [
            { sessionId: 's-1', text: 'a'.repeat(BLIND_PICK_MAX_CANDIDATE_TEXT + 1) },
            { sessionId: 's-2', text: 'valid' },
          ],
        },
        now,
      ),
    ).toThrow()
  })

  test('leaks zero sessionId, label, or original order while status is open', () => {
    const doc = createBlindPick(actor, baseInput, now, 1)
    const view = blindPickView(doc)
    const serialized = JSON.stringify(view)

    expect(view.status).toBe('open')
    expect(view.antiLengthBias).toBe(true)
    expect(view.criteria).toEqual([...BLIND_PICK_CRITERIA])
    expect(view.options.map((o) => o.optionId)).toEqual(['A', 'B'])
    expect(serialized).not.toContain('session-alpha')
    expect(serialized).not.toContain('session-beta')
    expect(serialized).not.toContain('Model Alpha Draft')
    expect(serialized).not.toContain('Model Beta Draft')
    expect(Object.keys(view.options[0])).toEqual(['optionId', 'text'])
    expect(Object.keys(view.options[1])).toEqual(['optionId', 'text'])
    expect('choice' in view).toBe(false)
    expect('winnerSessionId' in view).toBe(false)
    expect('revealedAt' in view).toBe(false)
  })

  test('reveals origin, winnerSessionId, checks, and note on picked', () => {
    const doc = createBlindPick(actor, baseInput, now, 1)
    const picked = pickBlindOption(
      doc,
      { choice: 'A', checks: allTrueChecks, note: 'Totals reconcile cleanly.' },
      later,
    )
    const view = blindPickView(picked)

    expect(view.status).toBe('picked')
    if (view.status === 'open') throw new Error('expected revealed view')
    expect(view.revision).toBe(2)
    expect(view.choice).toBe('A')
    expect(view.winnerSessionId).toBe('session-beta')
    expect(view.checks).toEqual(allTrueChecks)
    expect(view.note).toBe('Totals reconcile cleanly.')
    expect(view.revealedAt).toBe(later.toISOString())
    expect(view.options[0]).toEqual({
      optionId: 'A',
      text: 'Second attempt output',
      sessionId: 'session-beta',
      label: 'Model Beta Draft',
    })
    expect(view.options[1]).toEqual({
      optionId: 'B',
      text: 'First attempt output',
      sessionId: 'session-alpha',
      label: 'Model Alpha Draft',
    })
  })

  test('reveals origins without winnerSessionId on discarded (neither)', () => {
    const doc = createBlindPick(actor, baseInput, now, 0)
    const discarded = pickBlindOption(
      doc,
      { choice: 'neither', checks: { ...allTrueChecks, numbers: false } },
      later,
    )
    const view = blindPickView(discarded)

    expect(view.status).toBe('discarded')
    if (view.status === 'open') throw new Error('expected revealed view')
    expect(view.choice).toBe('neither')
    expect(view.winnerSessionId).toBeUndefined()
    expect(view.options[0].sessionId).toBe('session-alpha')
    expect(view.options[1].sessionId).toBe('session-beta')
  })

  test('rejects missing checklist criteria keys', () => {
    const doc = createBlindPick(actor, baseInput, now, 0)
    const incomplete = {
      complete: true,
      format: true,
      grounded: true,
      numbers: true,
      ready: true,
    } as unknown as BlindPickChecks

    expect(() => pickBlindOption(doc, { choice: 'A', checks: incomplete }, later)).toThrow(
      /6 checklist items/i,
    )
  })

  test('rejects double-pick with 409', () => {
    const doc = createBlindPick(actor, baseInput, now, 0)
    const picked = pickBlindOption(doc, { choice: 'B', checks: allTrueChecks }, later)

    try {
      pickBlindOption(picked, { choice: 'A', checks: allTrueChecks }, later)
      throw new Error('expected conflict')
    } catch (error) {
      expect((error as { status?: number }).status).toBe(409)
    }
  })
})
