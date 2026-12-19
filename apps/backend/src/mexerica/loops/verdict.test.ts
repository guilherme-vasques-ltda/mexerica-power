import { describe, expect, test } from 'bun:test'

import { computeVerdictChanges, parseVerdictRecord } from './verdict'

const T1 = new Date('2026-12-19T12:00:00Z')
const T2 = new Date('2026-12-19T13:00:00Z')
const T3 = new Date('2026-12-19T14:00:00Z')

describe('loop verdict parser', () => {
  test('returns null when there is no Verdict or Veredito section', () => {
    expect(
      parseVerdictRecord('Just a plain note without structured tail.', undefined, T1),
    ).toBeNull()
  })

  test('parses English and Portuguese headings and computes one-level previous diffs', () => {
    const first = parseVerdictRecord(
      [
        'Resumo da rodada',
        '',
        '## Veredito',
        '- Cliente-Alfa: ok - tudo em dia',
        '- Backup: ok',
      ].join('\n'),
      undefined,
      T1,
    )

    expect(first).toEqual({
      recordedAt: T1.toISOString(),
      parse: 'ok',
      outcome: 'OK',
      items: [
        { item: 'Cliente-Alfa', state: 'OK', reason: 'tudo em dia' },
        { item: 'Backup', state: 'OK' },
      ],
      changes: [],
    })

    const second = parseVerdictRecord(
      [
        '## Verdict',
        '- CLIENTE-ALFA: atencao - 2 chamados parados',
        '- Novo-Item: pendente',
        '## Notas',
        'ignoradas aqui',
      ].join('\n'),
      first ?? undefined,
      T2,
    )

    expect(second?.outcome).toBe('mixed')
    expect(second?.changes).toEqual([
      { item: 'CLIENTE-ALFA', from: 'OK', to: 'ATENCAO', kind: 'changed' },
      { item: 'Novo-Item', from: null, to: 'PENDENTE', kind: 'added' },
      { item: 'Backup', from: 'OK', to: null, kind: 'removed' },
    ])
    expect(second?.previous).toEqual({
      recordedAt: T1.toISOString(),
      parse: 'ok',
      outcome: 'OK',
      items: first!.items,
    })

    // Previous stays strictly one level deep.
    const third = parseVerdictRecord('## Verdict\n', second ?? undefined, T3)

    expect(third?.parse).toBe('ok')
    expect(third?.outcome).toBe('empty')
    expect(third?.previous).not.toHaveProperty('previous')
    expect(third?.changes).toEqual([
      { item: 'CLIENTE-ALFA', from: 'ATENCAO', to: null, kind: 'removed' },
      { item: 'Novo-Item', from: 'PENDENTE', to: null, kind: 'removed' },
    ])
  })

  test('marks malformed sections and duplicate items as contract_violation without guessing', () => {
    const prev = parseVerdictRecord('## Verdict\n- PR-1: OPEN', undefined, T1)!
    const bad = parseVerdictRecord('## Verdict\nnot a valid bullet', prev, T2)
    const dup = parseVerdictRecord('## Verdict\n- PR-1: OPEN\n- pr-1: MERGED', prev, T2)

    expect(bad?.parse).toBe('contract_violation')
    expect(bad?.items).toEqual([])
    expect(bad?.previous?.items).toEqual([{ item: 'PR-1', state: 'OPEN' }])
    expect(dup?.parse).toBe('contract_violation')

    // ok -> bad -> ok preserves the last good snapshot so changes are still detected.
    const recovered = parseVerdictRecord('## verdict\n- PR-1: MERGED', bad ?? undefined, T3)

    expect(recovered?.parse).toBe('ok')
    expect(recovered?.previous?.items).toEqual([{ item: 'PR-1', state: 'OPEN' }])
    expect(recovered?.changes).toEqual([
      { item: 'PR-1', from: 'OPEN', to: 'MERGED', kind: 'changed' },
    ])

    // Cross-newline heading must not match.
    expect(parseVerdictRecord('##\nVerdict\n- PR-1: OPEN', undefined, T1)).toBeNull()
  })

  test('computeVerdictChanges distinguishes unchanged items', () => {
    expect(
      computeVerdictChanges([{ item: 'A', state: 'OK' }], [{ item: 'A', state: 'OK' }]),
    ).toEqual([{ item: 'A', from: 'OK', to: 'OK', kind: 'unchanged' }])
  })
})
