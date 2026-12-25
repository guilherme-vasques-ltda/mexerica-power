import { describe, expect, test } from 'bun:test'

import { buildRecentMeetingNotesRecap, MAX_BRIEF_BULLETS } from './brief-meeting-prep'

describe('buildRecentMeetingNotesRecap', () => {
  test('caps at 3 bullets', () => {
    const notes = Array.from({ length: MAX_BRIEF_BULLETS + 1 }, (_, index) => ({
      id: `n${index}`,
      title: `Sync ${index}`,
      body: `## Summary\n- Decision number ${index}`,
      updatedAt: `2026-12-${10 + index}T10:00:00Z`,
    }))

    expect(buildRecentMeetingNotesRecap(notes).bullets).toHaveLength(MAX_BRIEF_BULLETS)
  })

  test('picks newest saved notes including Transcript excerpt headings', () => {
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
