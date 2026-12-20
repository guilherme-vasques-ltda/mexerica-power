import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { editorEvents } from '../../components/agent/panel/composerEditorEvents.ts'
import { handleComposerKeyDown } from '../../components/agent/panel/composerKeyDown.ts'
import { decisionKey } from '../../components/agent/panel/decisionKeys.ts'
import { routeSend } from '../../components/agent/panel/sendRouting.ts'
import { isMac } from '../../lib/platform.ts'
import { NO_QUEUE_CAPABILITIES, parseQueueCapabilities } from '../queue/contract.ts'
import { rememberQueueCapabilities } from '../queue/queue-first.ts'
import { handleQuickSendKeyDown } from '../quick-send/shortcuts.ts'

import { isComposerSendKey } from './mode.ts'
import {
  COMPOSER_SEND_KEY_STORAGE,
  readComposerSendKeyMode,
  setComposerSendKeyMode,
} from './preference.ts'

import type { ComposerState } from '../../components/agent/panel/useComposerState.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { KeyboardEvent } from 'react'

const preferences = new Map<string, string>()
const noop = () => {}

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => preferences.get(key) ?? null,
    setItem: (key: string, value: string) => preferences.set(key, value),
  },
})

afterEach(() => {
  preferences.clear()
  rememberQueueCapabilities(NO_QUEUE_CAPABILITIES)
})

function press(overrides: Partial<KeyboardEvent<HTMLDivElement>> = {}, native = {}) {
  const event = {
    key: 'Enter',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    defaultPrevented: false,
    preventDefault: () => {
      event.defaultPrevented = true
    },
    nativeEvent: { isComposing: false, keyCode: 13, ...native },
    ...overrides,
  }

  return event as KeyboardEvent<HTMLDivElement>
}

const modifier = isMac ? { metaKey: true } : { ctrlKey: true }
const multiline = 'enter-for-newline'

function composer({
  empty = false,
  blocked = false,
  readOnly = false,
  slash = false,
  mention = false,
  composing = false,
  suggestion = false,
  files = [] as string[],
} = {}) {
  const calls: (string | undefined)[] = []
  const state = {
    composingRef: { current: composing },
    isEmpty: empty,
    canCompleteSuggestion: empty && files.length === 0,
    nextPrompt: suggestion ? { scope: 'task', id: 'offer', text: 'A draft suggestion' } : null,
    suggestedPrompt: 'A draft suggestion',
    readText: () => (empty ? '' : 'A draft'),
    filePaths: files,
    onCompositionStart: noop,
    onCompositionEnd: noop,
    syncEmpty: noop,
  } as unknown as ComposerState

  function picker(open: boolean, name: string) {
    return {
      onInput: noop,
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
        if (!open || e.key !== 'Enter' || e.shiftKey) return false
        e.preventDefault()
        calls.push(name)

        return true
      },
    }
  }

  const events = editorEvents(state, picker(mention, '@'), picker(slash, '/'), {
    onPaste: noop,
    onKeyDown: (e) =>
      handleComposerKeyDown(e, state, {
        readOnly,
        sendBlocked: blocked,
        recallsOnKeyDown: () => false,
        insertText: (value) => calls.push(value),
        onNextPrompt: (insert) => {
          calls.push(insert ? 'insert-suggestion' : 'dismiss-suggestion')

          return true
        },
        submit: (mode) => {
          if (!empty || files.length) calls.push(mode)
        },
        onSendFirstQueued: () => calls.push('send-first-queued'),
        onQuickSendKeyDown: (event, queueOnly) =>
          handleQuickSendKeyDown(event, {
            canSendNow: true,
            hasPayload: !empty || files.length > 0,
            readOnly,
            sendBlocked: blocked,
            allowSendNowShortcut: !queueOnly,
            onSendNow: () => calls.push('steer'),
            onSendAndNext: () => calls.push(queueOnly ? 'queue-and-next' : 'send-and-next'),
          }),
      }),
  })

  return {
    calls,
    key: (...args: Parameters<typeof press>) => {
      const event = press(...args)

      events.onKeyDown(event)

      return event.defaultPrevented
    },
  }
}

test('the first run and unknown saved values preserve the previous send and steering shortcuts', () => {
  assert.equal(readComposerSendKeyMode(), 'enter-to-send')
  preferences.set(COMPOSER_SEND_KEY_STORAGE, 'unknown')
  assert.equal(readComposerSendKeyMode(), 'enter-to-send')
  const draft = composer()

  assert.equal(draft.key(), true)
  assert.equal(draft.key({ shiftKey: true }), false)
  assert.equal(draft.key(modifier), true)
  assert.deepEqual(draft.calls, [undefined, 'steer'])
  const empty = composer({ empty: true })

  assert.equal(empty.key(modifier), true)
  assert.deepEqual(empty.calls, ['send-first-queued'])
})

test('a device without writable storage can still switch its behavior for the current window', () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
  const denied = () => {
    throw new Error('Storage is unavailable')
  }

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: denied, setItem: denied },
  })
  try {
    assert.equal(readComposerSendKeyMode(), 'enter-to-send')
    setComposerSendKeyMode(multiline)
    const draft = composer()

    assert.equal(draft.key(), false)
    assert.equal(draft.key(modifier), true)
    assert.deepEqual(draft.calls, ['queue'])
  } finally {
    Object.defineProperty(globalThis, 'localStorage', storage)
    setComposerSendKeyMode('enter-to-send')
  }
})

test('multiline sends through the queue and never dispatches legacy steering, even from an empty editor', () => {
  setComposerSendKeyMode(multiline)
  assert.equal(preferences.get(COMPOSER_SEND_KEY_STORAGE), multiline)
  const draft = composer()
  const empty = composer({ empty: true })
  const attachment = composer({ empty: true, files: ['file.txt'] })

  assert.equal(draft.key(), false)
  assert.equal(draft.key({ shiftKey: true }), false)
  assert.equal(draft.key(modifier), true)
  assert.equal(draft.key({ ...modifier, altKey: true }), true)
  assert.equal(empty.key(modifier), true)
  assert.equal(attachment.key(modifier), true)
  assert.deepEqual(draft.calls, ['queue', 'queue-and-next'])
  assert.deepEqual(empty.calls, [])
  assert.deepEqual(attachment.calls, ['queue'])
})

test('Tab and Escape handle only the suggestion while the Send shortcut still queues a draft', () => {
  setComposerSendKeyMode(multiline)
  const empty = composer({ empty: true, suggestion: true })
  const draft = composer({ suggestion: true })
  const stopPropagation = () => empty.calls.push('stop-escape')

  assert.equal(empty.key({ key: 'Tab' }), true)
  assert.equal(empty.key({ key: 'Escape', stopPropagation }), true)
  assert.deepEqual(empty.calls, ['insert-suggestion', 'dismiss-suggestion', 'stop-escape'])
  assert.equal(draft.key(), false)
  assert.equal(draft.key(modifier), true)
  assert.deepEqual(draft.calls, ['queue'])
})

test('the explicit queue path uses existing send on both old and new servers, even when the run can steer', () => {
  setComposerSendKeyMode(multiline)
  const draft = composer()

  draft.key(modifier)
  const intent = draft.calls[0] as 'queue'
  const runtime: RuntimeExecution = {
    state: 'active',
    schemaVersion: 2,
    actions: { send: true, cancel: true, steer: true },
  }

  for (const advertised of [undefined, { queueFirst: true, queueReorder: true }]) {
    rememberQueueCapabilities(parseQueueCapabilities(advertised))
    assert.deepEqual(routeSend(runtime, undefined, undefined, intent), { steer: false })
  }
  assert.equal(routeSend(runtime, undefined, undefined, 'steer').steer, true)
})

test('pickers consume Enter before submit, while IME and a held Enter reach neither action', () => {
  for (const mode of ['enter-to-send', multiline] as const) {
    setComposerSendKeyMode(mode)
    const send = mode === multiline ? modifier : {}

    for (const [config, selection] of [
      [{ slash: true }, '/'],
      [{ mention: true }, '@'],
    ] as const) {
      const draft = composer(config)

      assert.equal(draft.key(send, { isComposing: true }), false)
      assert.equal(draft.key(send, { keyCode: 229 }), false)
      assert.equal(draft.key({ ...send, repeat: true }), true)
      assert.equal(draft.key(send), true)
      assert.deepEqual(draft.calls, [selection])
    }
    for (const config of [{ readOnly: true }, { blocked: true }, { composing: true }]) {
      const draft = composer(config)

      draft.key(send)
      draft.key({ ...send, defaultPrevented: true })
      assert.deepEqual(draft.calls, [])
    }
  }
})

test('suggestion completion populates the draft instead of sending it', () => {
  setComposerSendKeyMode(multiline)
  const draft = composer({ empty: true })

  assert.equal(draft.key({ key: 'Tab' }), true)
  assert.deepEqual(draft.calls, ['A draft suggestion'])
})

test('normal send owns its chord in the multiline editor, not when a decision card has focus', () => {
  const cmd = { ...press({ metaKey: true }), code: 'Enter', isComposing: false }

  assert.equal(decisionKey(cmd, true, true, true), null)
  assert.deepEqual(decisionKey(cmd, true, false, false), { kind: 'approve' })
  assert.deepEqual(decisionKey(cmd, true, true, false), { kind: 'approve' })
})

test('only the platform modifier sends in multiline mode; other chords stay available', () => {
  const command = press({ metaKey: true })
  const control = press({ ctrlKey: true })

  assert.equal(isComposerSendKey(command, multiline, true), true)
  assert.equal(isComposerSendKey(control, multiline, true), false)
  assert.equal(isComposerSendKey(command, multiline, false), false)
  assert.equal(isComposerSendKey(control, multiline, false), true)
  assert.equal(isComposerSendKey(press({ ctrlKey: true, metaKey: true }), multiline, false), false)
  assert.equal(isComposerSendKey(press({ metaKey: true, shiftKey: true }), multiline, true), false)
})
