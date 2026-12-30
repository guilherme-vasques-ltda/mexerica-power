import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ComposerState } from '../../components/agent/panel/useComposerState'
import type { ReviewPlayback } from './frames'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')

const save = mock(async (files: File[]) => files.map((file) => `/review/${file.name}`))

mock.module('../../components/agent/panel/composerClipboard', () => ({ saveClipboardFiles: save }))

const { createRoot } = await import('react-dom/client')
const { useLocalPromptSeed } =
  await import('../../components/agent/visualize/visualizePromptContext')
const { useComposerSeed } = await import('../../components/agent/panel/useComposerSeed')
const { insertTextIntoEditor, readEditorText } =
  await import('../../components/agent/panel/composerSerialize')
const { VideoReview } = await import('./VideoReview')
const { videoReview } = await import('./preference')
const { reviewDraft } = await import('./reviewNotes')

async function mount(playback: ReviewPlayback, capture = false) {
  const host = document.createElement('div')
  const editor = document.createElement('div')
  const root = createRoot(host)
  const send = mock(() => true)
  const draft = { text: '', paths: ['/original.pdf'] }
  const ref = { current: playback }

  document.body.append(host, editor)
  editor.contentEditable = 'true'
  editor.textContent = 'Existing request'
  let last: number | undefined
  const state = {
    seedAlreadySeen: (nonce: number) => {
      if (nonce === last) return true
      last = nonce

      return false
    },
    setFilePaths: (update: (previous: string[]) => string[]) => {
      draft.paths = update(draft.paths)
    },
  } as unknown as ComposerState

  function Chat({ scope, writable }: { scope: string; writable: boolean }) {
    const prompt = useLocalPromptSeed(null, undefined, writable, scope)

    useComposerSeed(state, {
      readOnly: !writable,
      sendBlocked: false,
      streaming: false,
      pendingSeed: prompt.seed,
      onSend: send,
      onSeedConsumed: prompt.consumed,
      clearDraft: () => {
        throw new Error('Review must preserve the draft')
      },
      insertText: (text, options) => {
        insertTextIntoEditor(editor, text, options)
        draft.text = readEditorText(editor)
      },
      insertMention: () => {},
    })

    return prompt.actions ? (
      <VideoReview
        key={scope}
        name="Cut.webm"
        playback={ref}
        append={prompt.actions.insert}
        canCapture={capture}
      />
    ) : null
  }
  const show = (scope = 'first', writable = true) =>
    act(() => root.render(<Chat scope={scope} writable={writable} />))
  const click = async (name: string) => {
    const button = Array.from(host.querySelectorAll('button')).find(
      (el) => (el.getAttribute('aria-label') || el.textContent?.trim()) === name,
    )

    assert.ok(button, name)
    await act(async () => button.click())
  }
  const write = async (text: string) => {
    const field = host.querySelector('textarea')

    assert.ok(field)
    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        field,
        text,
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  }
  const close = async () => {
    await act(() => root.unmount())
    host.remove()
    editor.remove()
  }

  await show()

  return { host, draft, send, show, click, write, close }
}

const waitForSeed = () =>
  act(async () => new Promise<void>((done) => requestAnimationFrame(() => done())))

test('comments seek, edit, remove, and append to the existing message without sending', async () => {
  const mark = mock(() => 65.125).mockReturnValueOnce(3.5)
  const seek = mock()
  const view = await mount({ mark, seek })

  try {
    await view.click('Video review')
    await view.click('Add comment')
    await view.write('First cut')
    await view.click('Save')
    await view.click('Add comment')
    await view.write('Change the ending')
    await view.click('Save')
    await view.click('01:05.125')
    assert.deepEqual(seek.mock.calls, [[65.125]])
    await view.click('Edit 01:05.125')
    await view.write('Shorten the ending')
    await view.click('Save')
    await view.click('Remove 00:03.500')
    assert.equal(view.draft.text, '')
    await view.click('Add to draft')
    await waitForSeed()
    assert.equal(
      view.draft.text,
      'Existing request\nVideo review — Cut.webm\n[01:05.125] Shorten the ending',
    )
    assert.deepEqual(view.draft.paths, ['/original.pdf'])
    assert.equal(view.send.mock.calls.length, 0)
    assert.equal(save.mock.calls.length, 0)
    await view.show('first', false)
    assert.equal(view.host.querySelector('button'), null)
  } finally {
    await view.close()
  }
})

test('a tainted frame falls back to a timed note and a disabled preference hides review', async () => {
  const canvas = document.createElement('canvas')
  const context = dom.HTMLCanvasElement.prototype.getContext
  const toBlob = dom.HTMLCanvasElement.prototype.toBlob

  Object.assign(dom.HTMLCanvasElement.prototype, {
    getContext: () => ({ drawImage() {} }),
    toBlob: () => {
      throw new DOMException('Protected', 'SecurityError')
    },
  })
  const view = await mount({ mark: () => 4, seek: () => {}, frame: () => canvas }, true)

  try {
    await view.click('Video review')
    await view.click('Screenshot')
    await view.write('Check the fade')
    await view.click('Save')
    await view.click('Add to draft')
    await waitForSeed()
    assert.match(view.draft.text, /\[00:04\.000\] Check the fade/u)
    assert.deepEqual(view.draft.paths, ['/original.pdf'])
    assert.equal(view.send.mock.calls.length, 0)
    await act(() => videoReview.set(false))
    assert.equal(view.host.querySelector('button'), null)
  } finally {
    await act(() => videoReview.set(true))
    await view.close()
    Object.assign(dom.HTMLCanvasElement.prototype, { getContext: context, toBlob })
  }
})

test('the selected region is saved as a local attachment only when added to the draft', async () => {
  const canvas = document.createElement('canvas')
  const context = dom.HTMLCanvasElement.prototype.getContext
  const toBlob = dom.HTMLCanvasElement.prototype.toBlob
  const drawImage = mock()

  canvas.width = 200
  canvas.height = 100
  Object.assign(dom.HTMLCanvasElement.prototype, {
    getContext: () => ({ drawImage }),
    toBlob: (done: BlobCallback) => done(new Blob(['frame'], { type: 'image/png' })),
  })
  const view = await mount({ mark: () => 10, seek: () => {}, frame: () => canvas }, true)

  try {
    await view.click('Video review')
    await view.click('Screenshot')
    await view.click('Select region')
    const width = Array.from(view.host.querySelectorAll('label'))
      .find((field) => field.textContent?.includes('Width'))
      ?.querySelector('input')

    assert.ok(width)
    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        width,
        '50',
      )
      width.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await view.click('Save')
    assert.deepEqual(drawImage.mock.calls.at(-1)?.slice(1), [0, 0, 100, 100, 0, 0, 100, 100])
    assert.equal(save.mock.calls.length, 0)
    await view.click('Add to draft')
    await waitForSeed()
    assert.equal(view.draft.paths.length, 2)
    assert.match(view.draft.text, /\[00:10\.000\] \(video-frame-[0-9a-f]{8}\.png\)/u)
    assert.equal(save.mock.calls.length, 1)
    assert.equal(view.send.mock.calls.length, 0)
  } finally {
    await view.close()
    Object.assign(dom.HTMLCanvasElement.prototype, { getContext: context, toBlob })
  }
})

test('keeps each mark with its displayed version and only seeks within that version and scene', async () => {
  const before = { key: {}, label: 'Cut · Version 1 · Before', min: 0, max: 6 }
  const after = { key: {}, label: 'Cut · Version 2 · After', min: 0, max: 8 }
  let shown = before
  const seek = mock()
  const view = await mount({ mark: () => 5, seek, source: () => shown })

  try {
    await view.click('Video review')
    await view.click('Add comment')
    await view.write('Original cut')
    await view.click('Save')
    shown = after
    await view.click('00:05.000')
    shown = { ...before, max: 4 }
    await view.click('00:05.000')
    assert.equal(seek.mock.calls.length, 0)
    shown = before
    await view.click('00:05.000')
    assert.deepEqual(seek.mock.calls, [[5]])
    shown = after
    await view.click('Add comment')
    await view.write('New cut')
    await view.click('Save')
    await view.click('Add to draft')
    await waitForSeed()
    assert.match(view.draft.text, /Cut · Version 1 · Before\n\[00:05\.000\] Original cut/u)
    assert.match(view.draft.text, /Cut · Version 2 · After\n\[00:05\.000\] New cut/u)
  } finally {
    await view.close()
  }
})

test('distinct cuts with the same label stay separate and missing frames cannot be appended', () => {
  const first = { id: 1, time: 1, text: 'First trim', source: { key: {}, label: 'Cut' } }
  const second = {
    id: 2,
    time: 2,
    text: 'Second trim',
    source: { key: {}, label: 'Cut' },
    image: new Blob(['frame']),
  }
  const draft = reviewDraft([first, second], ['/review/frame.png'])

  assert.match(draft, /Cut · Version 1\n\[00:01\.000\] First trim/u)
  assert.match(draft, /Cut · Version 2\n\[00:02\.000\] Second trim \(frame\.png\)/u)
  assert.throws(() => reviewDraft([first, second], []), /Incomplete frame attachments/u)
})
