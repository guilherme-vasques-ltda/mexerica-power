import { describe, expect, test } from 'bun:test'

import {
  extractUnconfirmedCommitments,
  filterHumanSegments,
  formatMeetingDriveMarkdown,
  isBotTranscriptSpeaker,
  looksLikeCommitment,
  normalizeTranscriptText,
} from './transcript-human-guard'

describe('transcript-human-guard (MEP-443)', () => {
  test('normalizes PT-BR and EN text consistently', () => {
    expect(normalizeTranscriptText('  Ação:   Enviar   Relatório  ')).toBe('acao: enviar relatorio')
  })

  test('detects bot speaker variants and filters bot suggestions out of commitments', () => {
    expect(isBotTranscriptSpeaker('Ada', 'Ada')).toBe(true)
    expect(isBotTranscriptSpeaker('ada (Mexerica)', 'Ada')).toBe(true)
    expect(isBotTranscriptSpeaker('Ana', 'Ada')).toBe(false)

    const segments = [
      {
        speaker: 'Ada',
        text: 'Posso criar tarefa e enviar o relatório amanhã.',
        kind: 'speech' as const,
        recallTimestampMs: 1_000,
      },
      {
        speaker: 'Maria',
        text: 'Vou enviar o contrato revisado até sexta.',
        kind: 'speech' as const,
        recallTimestampMs: 2_000,
      },
      {
        speaker: 'John',
        text: "I'll handle the Q3 metrics follow up.",
        kind: 'speech' as const,
        recallTimestampMs: 3_000,
      },
      {
        speaker: 'João',
        text: 'Bom dia pessoal, tudo bem?',
        kind: 'speech' as const,
        recallTimestampMs: 4_000,
      },
    ]

    expect(filterHumanSegments(segments, 'Ada')).toHaveLength(3)
    const commitments = extractUnconfirmedCommitments(segments, 'Ada')

    expect(commitments).toHaveLength(2)
    expect(commitments.map((c) => c.speaker)).toEqual(['Maria', 'John'])
    expect(commitments.every((c) => c.status === 'pending_human_confirmation')).toBe(true)
  })

  test('detects PT-BR and EN commitment cues while ignoring short small talk', () => {
    expect(looksLikeCommitment('oi')).toBe(false)
    expect(looksLikeCommitment('Vou agendar a revisão com o time')).toBe(true)
    expect(looksLikeCommitment('Action item: update billing docs')).toBe(true)
  })

  test('formats chronological markdown with human-confirmation warning for /transcriptions', () => {
    const start = new Date('2026-12-16T14:00:00Z')
    const end = new Date('2026-12-16T14:30:00Z')
    const md = formatMeetingDriveMarkdown({
      title: 'Weekly Product Sync',
      platform: 'google_meet',
      startedAt: start,
      endedAt: end,
      botName: 'Ada',
      segments: [
        {
          speaker: 'Carlos',
          text: 'Segundo ponto da pauta.',
          kind: 'speech',
          recallTimestampMs: start.getTime() + 125_000,
        },
        {
          speaker: 'Ana',
          text: 'Vou preparar o protótipo.',
          kind: 'speech',
          recallTimestampMs: start.getTime() + 30_000,
        },
      ],
    })

    expect(md).toContain('# Weekly Product Sync')
    expect(md).toContain('aguardando confirmacao humana')
    expect(md).toContain('- [ ] **[00:00] Ana:** Vou preparar o protótipo.')
    // Chronologically ordered even though inputs arrived out of order.
    expect(md.indexOf('Ana:** Vou preparar')).toBeLessThan(md.indexOf('Carlos:** Segundo ponto'))
  })
})
