import { describe, expect, test } from 'bun:test'

import {
  buildRecentMeetingNotesRecap,
  MAX_BRIEF_BULLETS,
  MAX_BULLET_LENGTH,
} from './brief-meeting-prep'

describe('buildRecentMeetingNotesRecap', () => {
  test('caps at 3 bullets', () => {
    const notes = Array.from({ length: MAX_BRIEF_BULLETS + 1 }, (_, index) => ({
      id: `n${String(index)}`,
      title: 'Solar sync',
      body: `## Summary\n- Decision number ${String(index)}`,
      updatedAt: `2026-12-${String(10 + index)}T10:00:00Z`,
    }))

    expect(buildRecentMeetingNotesRecap(notes, 'Solar').bullets).toHaveLength(MAX_BRIEF_BULLETS)
  })

  test('picks newest saved notes including Transcript excerpt headings', () => {
    const recap = buildRecentMeetingNotesRecap(
      [
        {
          id: 'old',
          title: 'Atlas call',
          body: '## Transcript excerpt\n- Discussed Q3 goals.',
          updatedAt: '2026-12-01T10:00:00Z',
        },
        {
          id: 'new',
          title: 'Atlas meeting',
          body: '## Transcript excerpt\n- Confirmed launch date for Friday.',
          updatedAt: '2026-12-19T10:00:00Z',
        },
      ],
      'Atlas',
    )

    expect(recap.bullets[0]).toContain('Confirmed launch date')
  })
})

describe('buildRecentMeetingNotesRecap in any app language', () => {
  test('skips the metadata line and reads the first section, whatever its heading', () => {
    const recap = buildRecentMeetingNotesRecap(
      [
        {
          id: 'n1',
          title: '定例会議',
          body: '2026-12-18 10:00 · 30 min · このコンピューターで録音\n\n文字起こしの抜粋\n来月の見積もりを金曜までに送る。',
          updatedAt: '2026-12-18T13:00:00.000Z',
        },
      ],
      '定例会議',
    )

    expect(recap.bullets).toEqual(['定例会議 (2026-12-18): 来月の見積もりを金曜までに送る。'])
  })

  test('reads past a header written one fact per line', () => {
    const recap = buildRecentMeetingNotesRecap(
      [
        {
          id: 'n2',
          title: 'Pedido de janeiro',
          body: '18 de dez. de 2026, 10:00\nDuração: 30 min\nParticipantes: Ana Souza\nGravada neste computador · Participantes avisados\n\nTrecho da transcrição\nFechamos 200 pães por semana.',
          updatedAt: '2026-12-18T13:00:00.000Z',
        },
      ],
      'Pedido de janeiro',
    )

    expect(recap.bullets).toEqual(['Pedido de janeiro (2026-12-18): Fechamos 200 pães por semana.'])
  })
})

test('only the same subject enters a recap, even when the unrelated note exhausts the budget', () => {
  const notes = ['Campanha Sul', 'Orçamento Norte', 'Ata da campanha Norte'].map((title, i) => ({
    id: String(i),
    title,
    updatedAt: `2026-11-0${String(3 - i)}`,
    body: i === 2 ? 'Entrega na quarta-feira.' : 'Campanha Norte '.repeat(500),
  }))

  expect(buildRecentMeetingNotesRecap(notes, 'Reunião semanal da CAMPANHA norte').bullets).toEqual([
    'Ata da campanha Norte (2026-11-01): Entrega na quarta-feira.',
  ])
  for (const title of ['', 'Sync', 'Reunião semanal', 'Campanha', 'Campanha Leste'])
    expect(buildRecentMeetingNotesRecap(notes, title).bullets).toEqual([])
})

test('preserves subject numbers and the bullet cap for long titles', () => {
  const title = `${'São Paulo '.repeat(18)}14`
  const notes = [{ id: '1', title, body: 'Aprovar revisão. '.repeat(80), updatedAt: '2026-12-05' }]

  expect(buildRecentMeetingNotesRecap(notes, title.replace('14', '15')).bullets).toEqual([])
  expect(
    buildRecentMeetingNotesRecap(notes, title.replaceAll('São', 'sao')).bullets[0],
  ).toHaveLength(MAX_BULLET_LENGTH)
})
