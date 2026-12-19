import { describe, expect, test } from 'bun:test'

import {
  buildPreMeetingPrep,
  buildRecentMeetingNotesRecap,
  MAX_BRIEF_BULLETS,
  MAX_PAST_NOTES,
  MAX_SOURCE_LENGTH,
} from './brief-meeting-prep'

describe('buildPreMeetingPrep', () => {
  test('matches past notes by whole-word participants and title and caps at 3 bullets', () => {
    const prep = buildPreMeetingPrep({ title: 'Alpha rollout sync', participants: ['Ana'] }, [
      {
        id: 'n1',
        title: 'Alpha kickoff',
        body: '## Summary\n- Agreed to launch phase one in January.',
        updatedAt: '2026-12-10T10:00:00Z',
      },
      {
        id: 'n2',
        title: 'Check-in with Ana',
        body: '## Summary\n- Ana requested catalog credentials review.',
        updatedAt: '2026-12-15T10:00:00Z',
      },
      {
        id: 'n3',
        title: 'Alpha budget',
        body: '## Summary\n- Approved initial budget cap.',
        updatedAt: '2026-12-12T10:00:00Z',
      },
      {
        id: 'n4',
        title: 'Alpha risks',
        body: '## Summary\n- Monitor migration timing.',
        updatedAt: '2026-12-11T10:00:00Z',
      },
      {
        id: 'unrelated',
        title: 'Dentist appointment',
        body: '## Summary\n- Book cleaning.',
        updatedAt: '2026-12-18T10:00:00Z',
      },
    ])

    expect(prep.bullets).toHaveLength(MAX_BRIEF_BULLETS)
    expect(prep.sourceNoteIds).not.toContain('unrelated')
    expect(prep.bullets.some((bullet) => bullet.includes('Ana'))).toBe(true)
  })

  test('does not match substring false positives like Ana inside analysis', () => {
    const prep = buildPreMeetingPrep({ title: 'Weekly planning', participants: ['Ana'] }, [
      {
        id: 'false-hit',
        title: 'Market analysis',
        body: '## Summary\n- Banana pricing analysis completed.',
        updatedAt: '2026-12-18T10:00:00Z',
      },
    ])

    expect(prep.bullets).toEqual([])
    expect(prep.sourceNoteIds).toEqual([])
    expect(prep.truncated).toBe(false)
  })

  test('does not mark truncated when >8 notes exist but none match', () => {
    const unrelated = Array.from({ length: MAX_PAST_NOTES + 5 }, (_, index) => ({
      id: `u${index}`,
      title: `Other topic ${index}`,
      body: '## Summary\n- Completely unrelated note.',
      updatedAt: `2026-12-${String(1 + index).padStart(2, '0')}T10:00:00Z`,
    }))
    const prep = buildPreMeetingPrep({ title: 'Project Orion' }, unrelated)

    expect(prep.bullets).toEqual([])
    expect(prep.truncated).toBe(false)
  })

  test('marks truncated when exceeding note or character budgets', () => {
    const notes = Array.from({ length: MAX_PAST_NOTES + 2 }, (_, index) => ({
      id: `n${index}`,
      title: `Alpha sync ${index}`,
      body: `## Summary\n- Decision ${index}\n${'x'.repeat(MAX_SOURCE_LENGTH)}`,
      updatedAt: `2026-12-${String(10 + index).padStart(2, '0')}T10:00:00Z`,
    }))
    const prep = buildPreMeetingPrep({ title: 'Alpha sync' }, notes)

    expect(prep.truncated).toBe(true)
    expect(prep.bullets.length).toBeLessThanOrEqual(MAX_BRIEF_BULLETS)
  })

  test('buildRecentMeetingNotesRecap picks newest saved notes including Transcript excerpt headings', () => {
    const recap = buildRecentMeetingNotesRecap([
      {
        id: 'old',
        title: 'Old call',
        body: '## Transcript excerpt\n- Discussed Q3 goals.',
        updatedAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'new',
        title: 'New call',
        body: '## Transcript excerpt\n- Confirmed launch date for Friday.',
        updatedAt: '2026-12-19T10:00:00Z',
      },
    ])

    expect(recap.sourceNoteIds).toEqual(['new', 'old'])
    expect(recap.bullets[0]).toContain('Confirmed launch date')
  })
})

describe('buildRecentMeetingNotesRecap in any app language', () => {
  test('skips the metadata line and reads the first section, whatever its heading', () => {
    const recap = buildRecentMeetingNotesRecap([
      {
        id: 'n1',
        title: '定例会議',
        body: '2026-12-18 10:00 · 30 min · このコンピューターで録音\n\n文字起こしの抜粋\n来月の見積もりを金曜までに送る。',
        updatedAt: '2026-12-18T13:00:00.000Z',
      },
    ])

    expect(recap.bullets).toEqual(['定例会議 (2026-12-18): 来月の見積もりを金曜までに送る。'])
  })

  test('reads past a header written one fact per line', () => {
    const recap = buildRecentMeetingNotesRecap([
      {
        id: 'n2',
        title: 'Pedido de janeiro',
        body: '18 de dez. de 2026, 10:00\nDuração: 30 min\nParticipantes: Ana Souza\nGravada neste computador · Participantes avisados\n\nTrecho da transcrição\nFechamos 200 pães por semana.',
        updatedAt: '2026-12-18T13:00:00.000Z',
      },
    ])

    expect(recap.bullets).toEqual(['Pedido de janeiro (2026-12-18): Fechamos 200 pães por semana.'])
  })
})
