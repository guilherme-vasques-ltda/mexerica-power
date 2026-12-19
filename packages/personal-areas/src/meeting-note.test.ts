import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildMeetingNote,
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
  assert.match(note.body, /## Summary\n- Approved January scope/)
  assert.match(note.body, /## Action items\n- \[ \] Lucas sends updated proposal/)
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
  assert.match(note.body, /## Transcript excerpt\nFirst words captured in the meeting\./)
  assert.doesNotMatch(note.body, /## Summary/)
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
      participants: 'Participantes',
      excerpt: 'Trecho da transcrição',
      transcript: 'Transcrição',
      speaker: 'Pessoa',
    },
  })

  assert.match(note.body, /Gravada neste computador · Participantes avisados · Participantes: Ana/)
  assert.match(note.body, /## Trecho da transcrição\nPrimeiras palavras\./)
  assert.match(note.body, /## Transcrição\n\[00:00\] Pessoa: Bom dia/)
  assert.doesNotMatch(note.body, /Transcript|Consent|Speaker/)
  assert.equal(parseMeetingDurationMinutes(note.body), 30)
})
