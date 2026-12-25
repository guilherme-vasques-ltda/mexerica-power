import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { NotesCommand } from '../personal-notes/contract'

// Recordings made outside a chat (a meeting, dictation in other apps) by a person whose team has no
// subscription: with a key of their own they get the text, as the chat's microphone gives it.
const dom = new Window()

for (const key of ['window', 'document', 'navigator', 'localStorage'] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: Reflect.get(dom, key),
  })

const SERVER = 'https://exemplo.invalid'
const refused = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'server words', code })}`)
const saved: string[] = []
const copied: string[] = []
const infos: [string, string | undefined][] = []
const errors: [string, string | undefined][] = []
const sent: { via: string; account: string; seconds?: number; prompt?: string }[] = []
let keys: { provider: string; status: string; last4: string }[] = []
let account = `u1@${SERVER}`
let server = SERVER
let providerFails: string | null = null
const bitRates: (number | undefined)[] = []

class FakeRecorder {
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  private stopListeners: (() => void)[] = []
  constructor(_stream: unknown, options?: { audioBitsPerSecond?: number }) {
    bitRates.push(options?.audioBitsPerSecond)
  }
  start() {
    this.state = 'recording'
  }
  addEventListener(type: string, listener: () => void) {
    if (type === 'stop') this.stopListeners.push(listener)
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['fala']) })
    for (const listener of this.stopListeners) listener()
  }
}

Object.defineProperty(globalThis, 'MediaRecorder', { configurable: true, value: FakeRecorder })
Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
})
Object.assign(window, {
  api: {
    apiUrlSync: () => server,
    globalDictationMic: async () => ({ ok: true }),
    globalDictationCopy: async (text: string) => {
      copied.push(text)

      return { ok: true }
    },
    mexericaDictationAccount: async () => ({ account, safe: true }),
    mexericaVoiceCapabilities: async () => ({ stt: ['openai'], tts: [], realtime: [] }),
    mexericaVoiceKeys: async () => keys,
    mexericaStopSpeaking: async () => {},
    mexericaTranscribe: async (
      as: string,
      provider: string,
      file: { seconds?: number },
      prompt?: string,
    ) => {
      sent.push({ via: provider, account: as, seconds: file.seconds, prompt })
      if (providerFails) throw refused(providerFails)

      return { text: 'Fechamos o pedido de janeiro.', language: null }
    },
    mexericaTranscribeOnServer: async (as: string) => {
      sent.push({ via: 'server', account: as })
      throw refused('subscription_required')
    },
    voiceTranscribe: async () => {
      sent.push({ via: 'team', account: '' })
      throw refused('subscription_required')
    },
  },
})
mock.module('../personal-notes/actions', () => ({
  fieldsOf: (note: unknown) => note,
  apply: async (_: unknown, command: NotesCommand) => {
    if (command.kind === 'note.create') saved.push(command.fields.body)

    return { rev: 1 }
  },
}))
mock.module('../../lib/analytics', () => ({ activeTeam: () => 'team-a' }))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: {
    info: (title: string, text?: string) => infos.push([title, text]),
    error: (title: string, text?: string) => errors.push([title, text]),
    success() {},
  },
}))

const meeting = await import('../meetings/localMeetingSession')
const { globalDictation, onDictationNotice } = await import('./globalDictationSession')
const { queryClient } = await import('../../lib/query/client')

const record = async () => {
  await meeting.startLocalMeeting({
    scope: { server: SERVER, teamId: 'team-a', userId: 'u1' },
    title: 'Pedido de janeiro',
    participants: ['Ana'],
    consentConfirmed: true,
  })
  await meeting.stopAndSaveLocalMeeting()
}
const ownKey = { provider: 'openai', status: 'ok', last4: '1234' }

beforeEach(() => {
  meeting.cancelLocalMeeting()
  queryClient.clear()
  for (const list of [saved, copied, infos, errors, sent, bitRates]) list.length = 0
  keys = [ownKey]
  account = `u1@${SERVER}`
  server = SERVER
  providerFails = null
})

test('a meeting is transcribed with the key of the person whose team has no subscription', async () => {
  await record()
  assert.deepEqual(
    sent.map(({ via, account: as }) => [via, as]),
    [['openai', `u1@${SERVER}`]],
  )
  assert.match(saved[0]!, /Fechamos o pedido de janeiro\./)
  assert.equal(meeting.getLocalMeetingSnapshot().phase, 'idle')
})

test('twenty minutes of a meeting fit the smallest provider limit', async () => {
  await record()
  const googleLimit = 14 * 1024 * 1024

  assert.ok(bitRates.at(-1)! / 8 < googleLimit / (meeting.MAX_LOCAL_MEETING_MS / 1_000))
})

test('dictation in other apps uses that key too', async () => {
  await globalDictation.toggle()
  await globalDictation.toggle()
  assert.deepEqual(
    sent.map(({ via }) => via),
    ['openai'],
  )
  assert.deepEqual(copied, ['Fechamos o pedido de janeiro.'])
})

test('with no key and no subscription the note is saved and the person is told what to add', async () => {
  keys = []
  await record()
  assert.deepEqual(
    sent.map(({ via }) => via),
    ['server'],
  )
  assert.equal(saved.length, 1)
  assert.deepEqual(infos, [
    ['Saved without transcription', 'Add a voice key in Settings > Voice to use the microphone.'],
  ])
  assert.ok(meeting.getLocalMeetingSnapshot().recovery?.audioBlob)
})

test('a key that stopped working says so and never falls to the server', async () => {
  providerFails = 'voice_key_invalid'
  await record()
  assert.deepEqual(
    sent.map(({ via }) => via),
    ['openai'],
  )
  assert.deepEqual(infos.at(-1), [
    'Saved without transcription',
    'Your voice key stopped working. Check it in Settings > Voice.',
  ])
})

test('dictation in other apps gives the same reason', async () => {
  providerFails = 'voice_key_invalid'
  const reasons: (string | undefined)[] = []
  const off = onDictationNotice((_notice, reason) => reasons.push(reason))

  await globalDictation.toggle()
  await globalDictation.toggle()
  off()
  assert.deepEqual(reasons, ['Your voice key stopped working. Check it in Settings > Voice.'])
  assert.deepEqual(copied, [])
})

test('a meeting recorded by one account is never sent under another', async () => {
  await meeting.startLocalMeeting({
    scope: { server: SERVER, teamId: 'team-a', userId: 'u1' },
    title: 'Pedido de janeiro',
    participants: [],
    consentConfirmed: true,
  })
  account = `u2@${SERVER}`
  await meeting.stopAndSaveLocalMeeting()
  assert.deepEqual(sent, [])
  assert.ok(meeting.getLocalMeetingSnapshot().recovery?.audioBlob)
})

test('nor under the same person id on another server', async () => {
  await meeting.startLocalMeeting({
    scope: { server: SERVER, teamId: 'team-a', userId: 'u1' },
    title: 'Pedido de janeiro',
    participants: [],
    consentConfirmed: true,
  })
  server = 'https://outro.invalid'
  account = `u1@${server}`
  await meeting.stopAndSaveLocalMeeting()
  assert.deepEqual(sent, [])
  assert.ok(meeting.getLocalMeetingSnapshot().recovery?.audioBlob)
})

test('dictation in other apps started by one account is never sent under another', async () => {
  const notices: string[] = []
  const off = onDictationNotice((notice) => notices.push(notice))

  await globalDictation.toggle()
  account = `u2@${SERVER}`
  await globalDictation.toggle()
  off()
  assert.deepEqual(sent, [])
  assert.deepEqual(copied, [])
  assert.equal(notices.at(-1), 'failed')
  assert.equal(globalDictation.phase(), 'idle')
})
