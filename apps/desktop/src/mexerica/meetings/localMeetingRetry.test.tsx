// "Try again" on a meeting whose audio was kept, against notes that refuse as the server does.
import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { renderToStaticMarkup } from 'react-dom/server'

import type { Note, NotesReply, NotesRequest, NotesScope } from '../personal-notes/contract'
import type { VoiceKey } from '../voice/contract'

const dom = new Window({ url: 'http://localhost/' })

for (const key of ['window', 'document', 'navigator', 'localStorage'] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: Reflect.get(dom, key),
  })

const SERVER = 'https://exemplo.invalid'
const ME = `u1@${SERVER}`
const WORDS = 'Fechamos o pedido de janeiro.'
const notes = new Map<string, Note>()
const writes: string[] = []
const summaries: string[] = []
let transcribed = 0
let transcript: string | null = null
let signedIn = ME
let answerLost = false
let keys: VoiceKey[] | null = null

const refused = (code: string): NotesReply => ({ ok: false, status: 409, code })

/** The main process and the server together: another account is refused before anything leaves. */
async function bridge(scope: NotesScope, request: NotesRequest): Promise<NotesReply> {
  if (`${scope.userId}@${scope.server}` !== signedIn) return { ok: false, status: 404 }
  if (request.kind === 'capability')
    return { ok: true, value: { personalNotes: true, version: 1, meetingSummary: 1 } }
  if (request.kind === 'list') return { ok: true, value: { notes: [] } }
  if (request.kind === 'summarize') {
    summaries.push(request.transcript)

    return { ok: false, status: 409, code: 'meeting_summary_no_model' }
  }
  if (request.kind === 'read') {
    const note = notes.get(request.id)

    return note ? { ok: true, value: { ...note } } : refused('personal_notes_gone')
  }
  if (request.kind !== 'apply') return { ok: false, status: 404 }
  const { operation: op } = request
  const row = notes.get(op.id)
  const at = new Date().toISOString()

  if (op.kind === 'note.create') {
    if (row) return refused('personal_notes_conflict')
    notes.set(op.id, { ...op.fields, id: op.id, rev: 1, createdAt: at, updatedAt: at })
  } else if (!row) return refused('personal_notes_gone')
  else if (row.rev !== op.baseRev) return refused('personal_notes_conflict')
  else if (op.kind === 'note.edit') notes.set(op.id, { ...row, ...op.fields, rev: row.rev + 1 })
  writes.push(op.kind)

  return answerLost
    ? { ok: false, status: 0 }
    : { ok: true, value: { id: op.id, rev: notes.get(op.id)?.rev ?? null } }
}

async function transcribe() {
  transcribed += 1
  if (transcript === null) throw new Error('offline')

  return { text: transcript, language: null }
}

class Recorder extends EventTarget {
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['fala']) })
    this.dispatchEvent(new Event('stop'))
  }
}

Object.defineProperty(globalThis, 'MediaRecorder', { configurable: true, value: Recorder })
Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
})
Object.assign(window, {
  api: {
    apiUrlSync: () => SERVER,
    globalDictationMic: async () => ({ ok: true }),
    mexericaPersonalNotes: bridge,
    mexericaDictationAccount: async () => ({ account: signedIn, safe: true }),
    mexericaVoiceCapabilities: async () => ({ version: 1, stt: ['openai'] }),
    mexericaVoiceKeys: async () => keys,
    mexericaTranscribe: transcribe,
    mexericaTranscribeOnServer: async () => {
      throw new Error(
        `__ATLAS_API_ERROR__${JSON.stringify({ message: '', code: 'voice_key_missing' })}`,
      )
    },
  },
})

const session = await import('./localMeetingSession')
const { LocalMeetingIndicator } = await import('./LocalMeetingIndicator')
const { queryClient } = await import('../../lib/query/client')
const { setActiveTeam } = await import('../../lib/analytics')

const openai: VoiceKey = {
  provider: 'openai',
  last4: '1234',
  status: 'ok',
  checkedAt: '2026-12-01T00:00:00.000Z',
}
const phase = () => session.getLocalMeetingSnapshot().phase
const only = () => {
  assert.equal(notes.size, 1)

  return [...notes.values()][0]!
}
const change = (fields: Partial<Note>) => {
  const note = only()

  notes.set(note.id, { ...note, ...fields, rev: note.rev + 1 })
}

/** Records and stops; the first transcription fails unless `transcript` is already set. */
async function record() {
  await session.startLocalMeeting({
    scope: { server: SERVER, teamId: 'team-a', userId: 'u1' },
    title: 'Pedido de janeiro',
    participants: ['Ana'],
    consentConfirmed: true,
    summarize: true,
  })
  await session.stopAndSaveLocalMeeting()
  writes.length = 0
}

beforeEach(() => {
  session.cancelLocalMeeting()
  queryClient.clear()
  notes.clear()
  writes.length = 0
  summaries.length = 0
  transcribed = 0
  transcript = null
  signedIn = ME
  setActiveTeam('team-a')
  answerLost = false
  keys = [openai]
})

test('kept audio offers to try again, not only to download', async () => {
  await record()
  const html = renderToStaticMarkup(<LocalMeetingIndicator />)

  assert.match(html, /Audio kept for download/u)
  assert.match(html, /Try again/u)
  assert.match(html, /Download audio/u)
})

test('two presses transcribe once, complete the same note and ask for one summary', async () => {
  await record()
  assert.doesNotMatch(only().body, /Fechamos/u)
  change({ title: 'Renomeada', pinned: true })
  transcript = WORDS
  await Promise.all([session.retrySaveMeetingRecovery(), session.retrySaveMeetingRecovery()])
  assert.equal(transcribed, 2)
  assert.match(only().body, /Fechamos o pedido de janeiro\./u)
  assert.deepEqual([only().title, only().pinned], ['Renomeada', true])
  assert.equal(summaries.length, 1)
  assert.match(summaries[0]!, /Fechamos o pedido de janeiro\./u)
  assert.equal(phase(), 'idle')
})

test('another failed transcription writes nothing, and brings no deleted note back', async () => {
  await record()
  const { body, rev } = only()

  await session.retrySaveMeetingRecovery()
  transcript = ''
  await session.retrySaveMeetingRecovery()
  assert.deepEqual([only().body, only().rev], [body, rev])
  notes.clear()
  await session.retrySaveMeetingRecovery()
  assert.equal(transcribed, 4)
  assert.deepEqual(writes, [])
  assert.equal(phase(), 'error')
  assert.ok(session.recoveryForActiveTeam()?.audioBlob)
})

test('text the person changed is never overwritten: the transcript gets one note of its own', async () => {
  await record()
  const mine = only().id

  change({ body: 'minhas anotações' })
  transcript = WORDS
  answerLost = true
  await session.retrySaveMeetingRecovery()
  assert.equal(phase(), 'error')
  answerLost = false
  // Changed while the bar still says it was not saved: it arrived, so nothing more is sent.
  const own = [...notes.values()].find(({ id }) => id !== mine)!

  notes.set(own.id, { ...own, body: `${own.body}\nvisto`, rev: 2 })
  await session.retrySaveMeetingRecovery()
  assert.equal(notes.get(mine)?.body, 'minhas anotações')
  assert.match(notes.get(own.id)!.body, /Fechamos o pedido de janeiro\.\nvisto/u)
  assert.equal(notes.size, 2)
  assert.equal(transcribed, 2)
  assert.equal(phase(), 'idle')
})

test('a change that lands between reading and writing is kept as well', async () => {
  await record()
  transcript = WORDS
  const { mexericaPersonalNotes } = window.api

  window.api.mexericaPersonalNotes = async (scope, request) => {
    const reply = await bridge(scope, request)

    if (request.kind === 'read') change({ body: 'escrito agora' })

    return reply
  }
  await session.retrySaveMeetingRecovery()
  window.api.mexericaPersonalNotes = mexericaPersonalNotes
  assert.equal(only().body, 'escrito agora')
  assert.equal(phase(), 'error')
  await session.retrySaveMeetingRecovery()
  assert.equal(notes.size, 2)
  assert.equal(transcribed, 2)
  assert.equal(phase(), 'idle')
})

test('a transcript for a note deleted since comes under a new id', async () => {
  await record()
  const { id } = only()

  notes.clear()
  transcript = WORDS
  await session.retrySaveMeetingRecovery()
  assert.notEqual(only().id, id)
  assert.match(only().body, /Fechamos o pedido de janeiro\./u)
})

test('a save whose answer was lost succeeds on the next try, with one note', async () => {
  transcript = WORDS
  answerLost = true
  await record()
  assert.equal(phase(), 'error')
  answerLost = false
  await session.retrySaveMeetingRecovery()
  assert.equal(only().rev, 1)
  assert.equal(phase(), 'idle')
  assert.equal(transcribed, 1)
  assert.equal(summaries.length, 1)
})

test('a lost answer while completing the note does not make a copy', async () => {
  await record()
  transcript = WORDS
  answerLost = true
  await session.retrySaveMeetingRecovery()
  answerLost = false
  await session.retrySaveMeetingRecovery()
  assert.equal(only().rev, 2)
  assert.deepEqual(writes, ['note.edit'])
  assert.equal(phase(), 'idle')
})

test('with another account or team, a press sends and writes nothing', async () => {
  await record()
  transcript = WORDS
  signedIn = `u2@${SERVER}`
  await session.retrySaveMeetingRecovery()
  signedIn = ME
  setActiveTeam('team-b')
  await session.retrySaveMeetingRecovery()
  assert.equal(transcribed, 1)
  assert.deepEqual(writes, [])
})

test('with no voice provider yet, adding a key and trying again gets the transcript', async () => {
  keys = []
  await record()
  assert.equal(transcribed, 0)
  assert.equal(phase(), 'error')
  transcript = WORDS
  keys = [openai]
  // What saving a key in Settings > Voice does.
  await queryClient.invalidateQueries({ queryKey: ['user', 'u1', 'mexerica-voice', 'keys'] })
  await session.retrySaveMeetingRecovery()
  assert.equal(transcribed, 1)
  assert.match(only().body, /Fechamos o pedido de janeiro\./u)
  assert.equal(phase(), 'idle')
})
