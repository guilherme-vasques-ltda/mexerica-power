import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { LocalMeetingUIState, PendingMeetingRecovery } from './localMeetingSave'

const dom = new Window({ url: 'http://localhost/' })

for (const key of ['window', 'document', 'navigator', 'localStorage'] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: Reflect.get(dom, key),
  })

const said: string[][] = []
const told: boolean[] = []

Object.assign(window, { api: { meetingUnsaved: async (unsaved: boolean) => told.push(unsaved) } })
mock.module('../../lib/analytics', () => ({ activeTeam: () => 'team-a' }))
mock.module('../../components/ui/toast', () => ({
  toast: { info: (...text: string[]) => said.push(text) },
}))

const { bindUnloadGuard } = await import('./localMeetingUnload')
const IDLE: LocalMeetingUIState = {
  phase: 'idle',
  title: '',
  elapsedMs: 0,
  warningShown: false,
  error: null,
  recovery: null,
}
let state = IDLE
const listeners = new Set<() => void>()
const show = (patch: Partial<LocalMeetingUIState>) => {
  state = { ...IDLE, ...patch }
  for (const listener of listeners) listener()
}
const kept = (teamId: string, audioBlob: Blob | null) =>
  ({ scope: { teamId }, audioBlob }) as unknown as PendingMeetingRecovery

for (const _ of [1, 2])
  bindUnloadGuard(
    () => state,
    (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
  )

/** Asks the page to close; whether it refused. */
function close(): boolean {
  const event = new dom.Event('beforeunload', { cancelable: true })

  dom.dispatchEvent(event)

  return event.defaultPrevented
}

beforeEach(() => {
  show({})
  said.length = 0
  told.length = 0
})

test('with no meeting the window closes without a word', () => {
  assert.equal(close(), false)
  assert.deepEqual(said, [])
})

test('each step of a meeting keeps the window open and says why, once', () => {
  const audio = new Blob(['fala'])
  const steps: [Partial<LocalMeetingUIState>, string[]][] = [
    [{ phase: 'starting' }, ['Waiting for microphone permission…']],
    [
      { phase: 'recording' },
      [
        'Recording locally',
        'A meeting is being recorded and uses the microphone. Try again when it ends.',
      ],
    ],
    [{ phase: 'transcribing' }, ['Transcribing meeting…']],
    [{ phase: 'saving' }, ['Saving to Meetings…']],
    [
      { phase: 'error', error: 'Audio kept for download', recovery: kept('team-a', audio) },
      ['Audio kept for download', 'You can download the audio file from the recovery bar.'],
    ],
    [
      { phase: 'error', error: 'Could not save meeting note', recovery: kept('team-a', null) },
      ['Could not save meeting note', 'Your meeting text is kept here. Retry saving or copy it.'],
    ],
    // Its bar is hidden in this team, so the message does not point to it.
    [
      { phase: 'error', error: 'Audio kept for download', recovery: kept('team-b', audio) },
      ['Local meeting', 'Unsaved changes'],
    ],
  ]

  for (const [patch, text] of steps) {
    said.length = 0
    show(patch)
    assert.equal(close(), true)
    assert.deepEqual(said, [text])
  }
})

test('updates are held from the start of a meeting until a note has it or it is let go', () => {
  for (const phase of ['starting', 'recording', 'recording', 'transcribing', 'saving'] as const)
    show({ phase })
  assert.deepEqual(told, [true])
  show({})
  show({})
  assert.deepEqual(told, [true, false])
})
