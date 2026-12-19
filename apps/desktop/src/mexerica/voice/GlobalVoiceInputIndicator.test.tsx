import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DictationSessionSnapshot } from './dictationSession'

let currentSnapshot: DictationSessionSnapshot = {
  phase: 'idle',
  target: null,
  startedAt: null,
  elapsedMs: 0,
  levels: [],
  activeAudioMode: 'transcribe',
  presented: false,
}
const listeners = new Set<() => void>()
let stopCalls = 0
let cancelCalls = 0

function setSnapshot(next: DictationSessionSnapshot) {
  currentSnapshot = next
  for (const listener of listeners) listener()
}

mock.module('./dictationSession', () => ({
  getDictationSessionSnapshot: () => currentSnapshot,
  subscribeDictationSession: (listener: () => void) => {
    listeners.add(listener)

    return () => listeners.delete(listener)
  },
  stopDictationSession: () => {
    stopCalls += 1
  },
  cancelDictationSession: () => {
    cancelCalls += 1
  },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  ResizeObserver: dom.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { GlobalVoiceInputIndicator } = await import('./GlobalVoiceInputIndicator')
const { DictationBar } = await import('../../components/agent/panel/DictationBar')

afterEach(() => {
  stopCalls = 0
  cancelCalls = 0
  setSnapshot({
    phase: 'idle',
    target: null,
    startedAt: null,
    elapsedMs: 0,
    levels: [],
    activeAudioMode: 'transcribe',
    presented: false,
  })
})

test('GlobalVoiceInputIndicator shows only when active and not presented, and wires actions', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  let opened = 0

  await act(async () => root.render(createElement(GlobalVoiceInputIndicator)))
  assert.equal(host.textContent, '')

  // Visible in current conversation: hidden.
  await act(async () =>
    setSnapshot({
      phase: 'recording',
      target: {
        ownerKey: 't1:a',
        draftKey: 't1:a',
        label: 'Alpha',
        open: () => {
          opened += 1
        },
      },
      startedAt: 0,
      elapsedMs: 5_000,
      levels: [],
      activeAudioMode: 'transcribe',
      presented: true,
    }),
  )
  assert.equal(host.textContent, '')

  // Switched away: visible with label, elapsed time, and buttons.
  await act(async () => setSnapshot({ ...currentSnapshot, presented: false }))
  assert.ok(host.textContent?.includes('Alpha'))
  assert.ok(host.textContent?.includes('0:05'))

  const goBtn = host.querySelector(
    '[aria-label="Go to conversation: Alpha"]',
  ) as unknown as HTMLElement
  const stopBtn = host.querySelector(
    '[aria-label="Stop and save draft"]',
  ) as unknown as HTMLButtonElement
  const cancelBtn = host.querySelector('[aria-label="Discard recording"]') as unknown as HTMLElement

  assert.ok(goBtn && stopBtn && cancelBtn)
  assert.equal(host.querySelector('[role="status"]')?.textContent, 'Recording voice input: Alpha')
  assert.equal(stopBtn.disabled, false)
  goBtn.click()
  stopBtn.click()
  cancelBtn.click()
  assert.equal(opened, 1)
  assert.equal(stopCalls, 1)
  assert.equal(cancelCalls, 1)

  // Transcribing: stop button is disabled, text shows Transcribing…
  await act(async () => setSnapshot({ ...currentSnapshot, phase: 'transcribing' }))
  assert.ok(host.textContent?.includes('Transcribing…'))
  assert.equal(
    (host.querySelector('[aria-label="Stop and save draft"]') as unknown as HTMLButtonElement)
      .disabled,
    true,
  )

  await act(async () => root.unmount())
  host.remove()
})

test('DictationBar renders attach-audio button only when onAttachAudio is provided', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  let attached = 0

  await act(async () =>
    root.render(
      createElement(DictationBar, {
        phase: { kind: 'recording', startedAt: 0 },
        elapsedMs: 1000,
        levels: [0.5],
        onCancel: () => {},
        onStop: () => {},
        onSend: () => {},
      }),
    ),
  )
  assert.equal(host.querySelector('[aria-label="Attach audio recording"]'), null)

  await act(async () =>
    root.render(
      createElement(DictationBar, {
        phase: { kind: 'recording', startedAt: 0 },
        elapsedMs: 1000,
        levels: [0.5],
        onCancel: () => {},
        onStop: () => {},
        onSend: () => {},
        onAttachAudio: () => {
          attached += 1
        },
      }),
    ),
  )
  const attachBtn = host.querySelector(
    '[aria-label="Attach audio recording"]',
  ) as unknown as HTMLElement

  assert.ok(attachBtn)
  attachBtn.click()
  assert.equal(attached, 1)

  await act(async () => root.unmount())
  host.remove()
})
