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
const { changeReview, reviewKey, versionLabel } = await import('./reviewStore')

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
        review={reviewKey(scope, 'cut')}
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

  return { host, editor, draft, send, show, click, write, close }
}

const waitForSeed = () =>
  act(async () => new Promise<void>((done) => requestAnimationFrame(() => done())))

test('Ctrl+Enter or Cmd+Enter saves the comment and plain Enter does not', async () => {
  const view = await mount({ mark: () => 1, seek: () => {} })
  const enter = (keys: object) =>
    act(async () => {
      view.host
        .querySelector('textarea')!
        .dispatchEvent(
          new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...keys }) as never,
        )
    })

  try {
    await view.click('Video review')
    for (const keys of [{ ctrlKey: true }, { metaKey: true }]) {
      await view.click('Add comment')
      await view.write('First cut')
      await enter({})
      assert.ok(view.host.querySelector('textarea'))
      await enter(keys)
      assert.equal(view.host.querySelector('textarea'), null)
    }
    assert.equal(view.host.querySelectorAll('li').length, 2)
    await view.click('Add to draft')
  } finally {
    await view.close()
  }
})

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
  Object.assign(globalThis, {
    createImageBitmap: async () => ({ width: 200, height: 100, close() {} }),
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

test('comments and an unsaved one wait for their own conversation until added to the draft', async () => {
  const playback = { mark: () => 2, seek: () => {} }
  let view = await mount(playback)

  try {
    await view.click('Video review')
    await view.click('Add comment')
    await view.write('Kept')
    await view.click('Save')
    await view.click('Add comment')
    await view.write('Still typing')
    await view.close()

    view = await mount(playback)
    assert.equal(view.host.querySelectorAll('li').length, 1)
    assert.equal(view.host.querySelector('textarea')?.value, 'Still typing')
    assert.notEqual(document.activeElement, view.host.querySelector('textarea'))
    assert.match(view.host.querySelector('button')?.textContent ?? '', /Video review1$/u)

    await view.show('second')
    assert.equal(view.host.querySelector('li'), null)
    assert.equal(view.host.querySelector('textarea'), null)
    await view.show('first')
    assert.equal(view.host.querySelectorAll('li').length, 1)

    await view.click('Save')
    await view.click('Add to draft')
    await waitForSeed()
    assert.match(view.draft.text, /Kept\n\[00:02\.000\] Still typing$/u)
    await view.close()
    view = await mount(playback)
    await view.click('Video review')
    assert.equal(view.host.querySelector('li'), null)
  } finally {
    await view.click('Video review')
    await view.close()
  }
})

test('saving, cancelling and removing hand the focus to the next comment', async () => {
  const view = await mount({ mark: () => 1, seek: () => {} })
  const focused = () => document.activeElement?.textContent

  try {
    await view.click('Video review')
    await view.click('Add comment')
    assert.equal(document.activeElement, view.host.querySelector('textarea'))
    await view.write('One')
    await view.click('Save')
    assert.equal(focused(), 'Add comment')
    ;(document.activeElement as HTMLElement).blur()
    await view.click('Add comment')
    await view.click('Cancel')
    assert.equal(focused(), 'Add comment')
    ;(document.activeElement as HTMLElement).blur()
    await view.click('Remove 00:01.000')
    assert.equal(focused(), 'Add comment')
  } finally {
    await view.click('Video review')
    await view.close()
  }
})

test('a protected video is captured from the window, and a late capture stays in its conversation', async () => {
  const canvas = document.createElement('canvas')
  const context = dom.HTMLCanvasElement.prototype.getContext
  const toBlob = dom.HTMLCanvasElement.prototype.toBlob
  let finish = (_image: Blob) => {}
  const capture = mock(
    () =>
      new Promise<Blob>((done) => {
        finish = done
      }),
  )

  canvas.width = 20
  canvas.height = 10
  Object.assign(dom.HTMLCanvasElement.prototype, {
    getContext: () => ({ drawImage() {} }),
    toBlob: () => {
      throw new DOMException('Protected', 'SecurityError')
    },
  })
  const view = await mount({ mark: () => 6, seek: () => {}, frame: () => canvas, capture }, true)

  try {
    await view.click('Video review')
    await view.click('Screenshot')
    assert.equal(capture.mock.calls.length, 1)
    await view.show('second')
    await act(async () => finish(new Blob(['shown'], { type: 'image/png' })))
    assert.equal(view.host.querySelector('textarea'), null)
    await view.show('first')
    assert.ok(view.host.querySelector('textarea'))
    assert.ok(view.host.querySelector('img'))
    await view.click('Cancel')
  } finally {
    await view.click('Video review')
    await view.close()
    Object.assign(dom.HTMLCanvasElement.prototype, { getContext: context, toBlob })
  }
})

test('a region field waits for a whole number and keeps the region inside the picture', async () => {
  const key = reviewKey('first', 'cut')
  const source = { key: 'Cut.webm', label: 'Cut.webm' }
  const crop = { left: 0, top: 0, width: 1, height: 1 }

  changeReview(key, () => ({
    notes: [],
    edit: { id: 1, time: 1, text: '', source, image: new Blob(['frame']), crop },
    expanded: true,
    versions: [],
  }))
  const view = await mount({ mark: () => 1, seek: () => {} })
  const field = (name: string) =>
    Array.from(view.host.querySelectorAll('label'))
      .find((label) => label.textContent?.startsWith(name))!
      .querySelector('input')!
  const type = (input: HTMLInputElement, value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        value,
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  const leave = (input: HTMLInputElement) =>
    act(() => {
      input.dispatchEvent(new dom.FocusEvent('focusout', { bubbles: true }) as unknown as Event)
    })

  try {
    await type(field('Width'), '')
    assert.equal(field('Width').value, '')
    await type(field('Width'), '50')
    assert.equal(field('Width').value, '50')
    await type(field('Width'), '500')
    assert.equal(field('Width').value, '500')
    await leave(field('Width'))
    assert.equal(field('Width').value, '100')
    await type(field('Left'), '30')
    await leave(field('Left'))
    assert.equal(field('Left').value, '30')
    assert.equal(field('Width').value, '70')
    await type(field('Width'), '')
    await leave(field('Width'))
    assert.equal(field('Width').value, '70')
  } finally {
    await view.close()
    changeReview(key, () => ({ notes: [], expanded: false, versions: [] }))
  }
})

test('a version opens only after a comment on another one, and undoing a change returns to it', async () => {
  let plan = { title: 'Launch' }
  const label = () => versionLabel(reviewKey('first', 'cut'), { ...plan })
  const seek = mock()
  const view = await mount({
    mark: () => 1,
    seek,
    source: () => ({ key: { ...plan }, label: `Cut · ${label()}` }),
  })
  const comment = async (text: string) => {
    await view.click('Add comment')
    await view.write(text)
    await view.click('Save')
  }

  try {
    for (const title of ['L', 'La', 'Launch']) {
      plan = { title }
      assert.equal(label(), 'Version 1')
    }
    await view.click('Video review')
    await comment('First')
    plan = { title: 'Launc' }
    plan = { title: 'Laun' }
    assert.equal(label(), 'Version 2')
    await comment('Second')
    plan = { title: 'Launch' }
    assert.equal(label(), 'Version 1')
    await comment('Third')
    await view.click('00:01.000')
    assert.deepEqual(seek.mock.calls, [[1]])
    await view.click('Add to draft')
    await waitForSeed()
    assert.match(
      view.draft.text,
      /Cut · Version 1\n\[00:01\.000\] First\n\[00:01\.000\] Third\n\nVideo review — Cut · Version 2\n\[00:01\.000\] Second$/u,
    )
  } finally {
    await view.close()
  }
})
