import assert from 'node:assert/strict'
import test from 'node:test'

import {
  addMeetingSummary,
  buildMeetingNote,
  meetingSection,
  readMeetingSteps,
  readMeetingPreview,
  formatMeetingDuration,
  formatTranscriptOffset,
  MAX_MEETING_NOTE_BODY,
  MEETINGS_CATEGORY,
  parseMeetingDurationMinutes,
} from './meeting-note.ts'

test('formats meeting durations and transcript timestamps cleanly', () => {
  assert.equal(formatMeetingDuration(0), '0 min')
  assert.equal(formatMeetingDuration(34 * 60_000), '34 min')
  assert.equal(formatMeetingDuration(65 * 60_000), '1h 05 min')
  assert.equal(formatTranscriptOffset(12_000), '[00:12]')
  assert.equal(formatTranscriptOffset(3_725_000), '[01:02:05]')
  assert.equal(parseMeetingDurationMinutes('2026-12-19 10:00 · 34 min · Local recording'), 34)
  assert.equal(parseMeetingDurationMinutes('2026-12-19 10:00 · 1h 05 min · Local recording'), 65)
  assert.equal(parseMeetingDurationMinutes('Just a regular note'), null)
})

test('builds a structured meeting note under the meetings category', () => {
  const note = buildMeetingNote({
    title: 'Client sync',
    startedAt: '2026-12-19T14:00:00.000Z',
    durationMs: 25 * 60_000,
    source: 'local',
    participants: ['Ana', 'Lucas'],
    summaryBullets: ['Approved January scope'],
    actionItems: ['Lucas sends updated proposal'],
    transcript: [
      { speaker: 'You', text: 'Let us confirm the timeline.', offsetMs: 5_000 },
      { speaker: 'Ana', text: 'January works for us.', offsetMs: 22_000 },
    ],
  })

  assert.equal(note.category, MEETINGS_CATEGORY)
  assert.equal(note.title, 'Client sync')
  assert.equal(note.truncated, false)
  assert.match(note.body, /25 min/)
  assert.match(note.body, /Local recording \(no bot\)/)
  assert.match(note.body, /Participants: Ana, Lucas/)
  assert.match(note.body, /\n\nSummary\n- Approved January scope/)
  assert.match(note.body, /\n\nAction items\n- Lucas sends updated proposal/)
  assert.match(note.body, /\[00:05\] You: Let us confirm the timeline\./)
})

test('truncates oversized transcripts while preserving summary and staying inside limit', () => {
  const longLine = 'a'.repeat(1_000)
  const transcript = Array.from({ length: 130 }, (_, index) => ({
    speaker: 'Speaker',
    text: `${index}: ${longLine}`,
    offsetMs: index * 1_000,
  }))
  const note = buildMeetingNote({
    title: 'Very long meeting',
    startedAt: '2026-12-19T14:00:00.000Z',
    durationMs: 90 * 60_000,
    summaryBullets: ['Critical decision stays intact'],
    transcript,
  })

  assert.equal(note.truncated, true)
  assert.ok(note.body.length <= MAX_MEETING_NOTE_BODY)
  assert.match(note.body, /Critical decision stays intact/)
  assert.match(note.body, /\[Transcript truncated to fit note size limit\]/)
})

test('records consent audit marker and uses honest Transcript excerpt heading', () => {
  const note = buildMeetingNote({
    title: 'Local check-in',
    startedAt: '2026-12-19T14:00:00.000Z',
    durationMs: 10 * 60_000,
    consentConfirmed: true,
    transcriptExcerpt: 'First words captured in the meeting.',
    transcript: [{ speaker: 'Meeting audio', text: 'First words captured in the meeting.' }],
  })

  assert.match(note.body, /Consent confirmed/)
  assert.match(note.body, /\n\nTranscript excerpt\nFirst words captured in the meeting\./)
  assert.doesNotMatch(note.body, /Summary/)
})

test('writes the note in the language the app passes', () => {
  const note = buildMeetingNote({
    title: 'Alinhamento',
    startedAt: new Date(2026, 11, 19, 10, 0),
    durationMs: 30 * 60_000,
    consentConfirmed: true,
    participants: ['Ana'],
    transcriptExcerpt: 'Primeiras palavras.',
    transcript: [{ speaker: '', text: 'Bom dia', offsetMs: 0 }],
    labels: {
      localSource: 'Gravada neste computador',
      consent: 'Participantes avisados',
      duration: 'Duração',
      participants: 'Participantes',
      excerpt: 'Trecho da transcrição',
      transcript: 'Transcrição',
      speaker: 'Pessoa',
    },
  })

  assert.match(
    note.body,
    /\nDuração: 30 min\nParticipantes: Ana\nGravada neste computador · Participantes avisados\n\n/,
  )
  assert.match(note.body, /\n\nTrecho da transcrição\nPrimeiras palavras\./)
  assert.match(note.body, /\n\nTranscrição\n\[00:00\] Pessoa: Bom dia/)
  assert.doesNotMatch(note.body, /Transcript|Consent|Speaker|Duration|#/)
  assert.equal(parseMeetingDurationMinutes(note.body), 30)
})

test('a card reads duration, participants and the excerpt without its heading', () => {
  const { body } = buildMeetingNote({
    title: 'Pedido de janeiro',
    startedAt: new Date(2026, 11, 19, 13, 0),
    durationMs: 28 * 60_000,
    consentConfirmed: true,
    participants: ['Ana Souza', 'Marina Costa'],
    transcriptExcerpt: 'Fechamos 200 pães por semana.',
    transcript: [{ speaker: 'Áudio', text: 'Fechamos 200 pães por semana.' }],
    labels: {
      localSource: 'Gravada neste computador',
      consent: 'Participantes avisados',
      participants: 'Participantes',
      excerpt: 'Trecho da transcrição',
    },
  })

  assert.deepEqual(readMeetingPreview(body.slice(0, 240)), {
    duration: '28 min',
    participants: ['Ana Souza', 'Marina Costa'],
    excerpt: 'Fechamos 200 pães por semana.',
  })
})

test('a summary shows its points; a note typed by hand is not read as a meeting', () => {
  assert.deepEqual(readMeetingPreview('1h 05 min · Local\n\nResumo\n- Prazo na sexta\n- Frete'), {
    duration: '1h 05 min',
    participants: [],
    excerpt: 'Prazo na sexta · Frete',
  })
  assert.equal(readMeetingPreview('Comprar fermento e sal grosso'), null)
})

test('a preview cut by the list ends on a whole word with an ellipsis', () => {
  const preview = '41 min · Local\n\nTrecho\nLucas confirma 40 sacos. Contato: luca'

  assert.equal(readMeetingPreview(preview, true)?.excerpt, 'Lucas confirma 40 sacos. Contato…')
  assert.equal(
    readMeetingPreview(preview, false)?.excerpt,
    'Lucas confirma 40 sacos. Contato: luca',
  )
})

test('a cut preview drops the partial word and any trailing punctuation or spacing', () => {
  const preview = '41 min · Local\n\nTrecho\nPrazo na sexta,\t  ;: fre'

  assert.equal(readMeetingPreview(preview, true)?.excerpt, 'Prazo na sexta…')
})

test('a cut preview with long runs of spaces is trimmed quickly', () => {
  const preview = `41 min · Local\n\nTrecho\nA ${' '.repeat(50_000)}x${'\t'.repeat(50_000)}y`
  const started = performance.now()

  assert.equal(readMeetingPreview(preview, true)?.excerpt, `A ${' '.repeat(50_000)}x…`)
  assert.ok(performance.now() - started < 1_000)
})

test('the note header carries the date as the app writes it', () => {
  const { body } = buildMeetingNote({
    title: 'x',
    startedAt: new Date(2026, 11, 19, 13, 0),
    dateLabel: '19 de dez. de 2026, 13:00',
    durationMs: 60_000,
    transcript: [],
  })

  assert.match(body, /^19 de dez\. de 2026, 13:00\nDuration: 1 min\n/)
})

const summarized = {
  title: 'Pedido',
  startedAt: '2026-12-22T10:00:00',
  durationMs: 600_000,
  summaryBullets: ['O pedido foi fechado.'],
  decisions: ['Pedido fechado\n  “fechamos o pedido”'],
  actionItems: ['Enviar a planilha'],
  transcript: [{ speaker: 'Áudio', text: 'fechamos o pedido' }],
}

test('writes summary, decisions, next steps and transcript in that order, and no empty part', () => {
  const { body } = buildMeetingNote(summarized)
  const order = [
    'Summary\n- O pedido',
    'Decisions\n- Pedido',
    'Action items\n- Enviar',
    'Transcript\n',
  ]

  assert.deepEqual(
    order.map((part) => body.indexOf(part)).toSorted((a, b) => a - b),
    order.map((part) => body.indexOf(part)),
  )
  assert.ok(order.every((part) => body.includes(part)))
  assert.equal(readMeetingPreview(body)?.excerpt, 'O pedido foi fechado.')
  assert.doesNotMatch(buildMeetingNote({ ...summarized, decisions: [] }).body, /Decisions/u)
})

test('a very long recording loses transcript, never summary', () => {
  const { body, truncated } = buildMeetingNote({
    ...summarized,
    transcript: [{ speaker: 'Áudio', text: 'a'.repeat(MAX_MEETING_NOTE_BODY) }],
  })

  assert.equal(truncated, true)
  assert.match(body, /Enviar a planilha/u)
})

test('adds the summary to a note the person changed without losing a word of it', () => {
  const { body } = buildMeetingNote({
    ...summarized,
    summaryBullets: [],
    decisions: [],
    actionItems: [],
  })
  const mine = `${body}\nMinha observação`
  const added = addMeetingSummary(mine, ['Summary\n- Fechado'])

  assert.equal(added?.replace('\n\nSummary\n- Fechado', ''), mine)
  assert.equal(readMeetingPreview(added ?? '')?.excerpt, 'Fechado')
  assert.equal(addMeetingSummary('só texto', ['Summary\n- A']), 'Summary\n- A\n\nsó texto')
  assert.equal(addMeetingSummary('a'.repeat(MAX_MEETING_NOTE_BODY), ['Summary\n- A']), null)
})

test('reads one part of a note back, and each next step with its quote', () => {
  const { body } = buildMeetingNote({
    ...summarized,
    actionItems: ['Enviar a planilha\n  “eu envio a planilha”', 'Ligar para a Ana'],
  })

  assert.deepEqual(readMeetingSteps(body, 'Action items'), [
    { text: 'Enviar a planilha', quote: '“eu envio a planilha”' },
    { text: 'Ligar para a Ana', quote: '' },
  ])
  assert.deepEqual(readMeetingSteps(body, 'Outro título'), [])
  assert.equal(meetingSection(body, 'Summary'), '- O pedido foi fechado.')
  assert.equal(meetingSection(`${body}\n\nfim`, 'Transcript', true)?.endsWith('fim'), true)
})
