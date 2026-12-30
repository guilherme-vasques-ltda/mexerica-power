import { expect, test } from 'bun:test'

import { prepararLeituraSpark } from './spark'

const scope = { conta: 'pessoa+exemplo@example.test', pastaOuCalendario: 'Reuniões da equipe' }
const dates = { inicio: '2026-04-13', fim: '2026-04-18' }
const events = { ...scope, consulta: 'eventos', ...dates }
const inbox = { ...scope, pastaOuCalendario: 'Inbox', consulta: 'triagem' }

test('formats dated calendar lookups and limits invitation previews to the given folder', () => {
  const result = prepararLeituraSpark('agenda', events)

  expect(result.structuredContent).toEqual({
    argv: [
      'events',
      '--start',
      dates.inicio,
      '--end',
      dates.fim,
      '--in',
      'pessoa+exemplo@example.test:Reuniões da equipe',
      '--json',
    ],
    linha:
      "spark 'events' '--start' '2026-04-13' '--end' '2026-04-18' '--in' 'pessoa+exemplo@example.test:Reuniões da equipe' '--json'",
  })
  const invitations = prepararLeituraSpark('agenda', { ...inbox, consulta: 'convites' })

  expect(invitations.structuredContent).toMatchObject({
    argv: [
      'emails',
      'pessoa+exemplo@example.test:Inbox',
      '--filter',
      'category:invitation newer_than:7d',
      '--page-size',
      '10',
      '--json',
    ],
  })
})

const mail = (args: Record<string, unknown>) =>
  prepararLeituraSpark('triagem-email', { ...inbox, ...args }).structuredContent
const listing = (period: string, count: string) => ({
  argv: [
    'emails',
    'pessoa+exemplo@example.test:Inbox',
    '--filter',
    period,
    '--page-size',
    count,
    '--json',
  ],
})

test('uses the shorter triage window by default and only one weekly sample', () => {
  expect(mail({})).toMatchObject(listing('newer_than:1d', '20'))
  expect(mail({ dias: 3 })).toMatchObject(listing('newer_than:3d', '20'))
  expect(mail({ consulta: 'resumo' })).toMatchObject(listing('newer_than:7d', '30'))
})

test('rejects broader access, mixed scopes and unsafe literals without repeating them', () => {
  const invalid = [
    inbox,
    { ...events, fim: '2026-04-21' },
    { ...events, fim: '2026-04-10' },
    { ...events, inicio: '2026-02-30' },
    { ...events, dias: 1 },
    { ...events, consulta: 'convites' },
    { ...events, consulta: 'event' },
    { ...events, extra: '--include-hidden' },
    { ...events, conta: 'Inbox' },
    { ...events, conta: "pessoa'@example.test" },
    { ...events, conta: '-nome@example.test' },
    ...[
      '',
      ' ',
      'Inbox ',
      '--all',
      'Equipe:Inbox',
      'A\nB',
      'A\r',
      'A,B',
      'A;B',
      "A'B",
      'A’B',
      'A$B',
    ].map((pastaOuCalendario) => ({ ...events, pastaOuCalendario })),
  ]

  for (const args of invalid) {
    const error = prepararLeituraSpark('agenda', args)

    expect(error.isError).toBe(true)
    expect(JSON.stringify(error)).not.toContain('example.test')
  }
  for (const args of [events, { ...inbox, dias: 4 }, { ...inbox, consulta: 'action' }])
    expect(prepararLeituraSpark('triagem-email', args).isError).toBe(true)
})
