import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = { window: dom, navigator: dom.navigator }

browser.IS_REACT_ACT_ENVIRONMENT = true
for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const toasts: string[] = []
const uncaught: unknown[] = []
const comments: [string, string[]][] = []
const saved: string[] = []
let user = 'owner'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

const png = (size = 8) => ({ byteLength: size, buffer: new Uint8Array(size) })
const picture = (bytes = 8, width = 800, empty = false): Record<string, unknown> => ({
  isEmpty: () => empty,
  getSize: () => ({ width, height: 600 }),
  toPNG: () => png(bytes).buffer,
  resize: (next: { width: number }) => picture(Math.floor(bytes / 2), next.width),
})

type Page = {
  url: string
  zoom: number
  capture: () => Promise<unknown>
  script: (code: string) => Promise<unknown>
  scripts: string[]
}
let page: Page
// The view is 800×600 on screen; a dense screen only changes the pixels of the capture.
const shown = { width: 800, height: 600 }
let views: HTMLElement[] = []

function freshPage(url = 'https://example.com/a') {
  page = {
    url,
    zoom: 1,
    capture: async () => picture(),
    script: async () => [0, 120],
    scripts: [],
  }
}

mock.module('../browser-audio/webview', () => ({
  createBrowserWebview: () => {
    const view = document.createElement('div')

    Object.defineProperties(view, {
      clientWidth: { get: () => shown.width },
      clientHeight: { get: () => shown.height },
    })
    Object.assign(view, {
      getURL: () => page.url,
      getZoomFactor: () => page.zoom,
      setZoomFactor: (zoom: number) => {
        page.zoom = zoom
      },
      capturePage: () => page.capture(),
      executeJavaScript: (code: string) => {
        // Electron throws on the spot, before there is a promise to catch.
        if (!view.isConnected) throw new Error('The WebView must be attached to the DOM')
        page.scripts.push(code)

        return page.script(code)
      },
      canGoBack: () => false,
      canGoForward: () => false,
      getWebContentsId: () => 1,
      loadURL: async () => {},
    })
    views.push(view)

    return { view, detachAudio: () => {} }
  },
}))
const blobs = new Map<string, number>()
const createObjectURL = URL.createObjectURL.bind(URL)

URL.createObjectURL = (blob: Blob) => {
  const url = createObjectURL(blob)

  blobs.set(url, blob.size)

  return url
}

mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (title: string) => toasts.push(title),
    error: (title: string) => toasts.push(title),
  },
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: user }) }))
const profile = { current: { kind: 'personal', id: 'p', partition: 'persist:p' } }

mock.module('../browser-profiles/useProfile', () => ({
  useProfile: () => ({ profile, failure: false, retry: () => {} }),
}))
mock.module('../browser-profiles/ProfileMenu', () => ({ ProfileMenu: () => null }))
mock.module('../browser-profiles/HistoryButtons', () => ({
  HistoryButtons: () => null,
  ExternalPageButton: () => null,
}))
mock.module('../browser-live/BrowserLive', () => ({ BrowserTabControls: () => null }))
mock.module('../browser-audio/BrowserAudioButton', () => ({ BrowserAudioButton: () => null }))
mock.module('../../views/browser/BrowserExtensions', () => ({ BrowserExtensions: () => null }))
mock.module('../../views/browser/localPreviewRecorder', () => ({
  localPreviewRecorder: () => ({
    capture: async () => {},
    invalidate: () => {},
    dispose: () => {},
    navigatedInPage: async () => {},
  }),
}))
mock.module('../../app/pageMeta', () => ({
  PageMeta: ({ children }: { children: unknown }) => children,
}))
mock.module('../../app/workspace/watchedDockTabs', () => ({
  registerBrowserView: () => () => {},
}))
let flattened = 16
let flattening: Promise<void> | null = null

mock.module('../image-annotation/flattenAnnotation', () => ({
  AnnotationSizeLimitError: class extends Error {},
  MAX_UPLOAD_IMAGE_BYTES: 100 * 1024 * 1024,
  flattenAnnotatedImage: async () => {
    const size = flattened

    await flattening

    return new File([new Uint8Array(size)], 'page.png')
  },
}))
let savePictures = async (names: string[]) => names.map((name) => 'drafts/' + name)

mock.module('../../api', () => ({
  api: {
    savePastedAttachments: ({ files }: { files: { name: string }[] }) => {
      const names = files.map((file) => file.name)

      saved.push(...names)

      return savePictures(names)
    },
  },
}))
mock.module('../../app/workspace/openInApp', () => ({ openInApp: () => {} }))
mock.module('../chat/private-bot', () => ({ privateDestination: async () => 'bot' }))
mock.module('../../components/channels/botChannel', () => ({
  openBotChannel: (_team: string, _bot: string, open: (key: string) => void) =>
    open('agent-session:chat'),
}))
mock.module('../../components/sidebar/sidebarModeStore', () => ({ setSidebarMode: () => {} }))

const { createRoot } = await import('react-dom/client')
const { BrowserView } = await import('../../views/BrowserView')
const { WorkspaceTabContext } = await import('../../hooks/useWorkspaceTab')
const { previewLink, sha256 } = await import('../prototypes/reference')
const { channelSeed, consumeChannelSeed, seedChannelComposer } =
  await import('../../components/channels/channelSeed')
const { queryClient } = await import('../../lib/query/client')
const { setBroadcastMode } = await import('../broadcast-mode/broadcastStore')

type Props = {
  team?: string
  active?: boolean
  conversation?: string
  url?: string
  zoom?: number
}

let done: (() => Promise<void>) | undefined

afterEach(async () => {
  await done?.()
  done = undefined
  document.body.innerHTML = ''
  queryClient.clear()
  setBroadcastMode(false)
  drain()
  for (const list of [toasts, comments, saved, uncaught]) list.length = 0
  views = []
  user = 'owner'
  flattened = 16
  flattening = null
  savePictures = async (names) => names.map((name) => 'drafts/' + name)
})

/** The composer queues appended seeds behind what was already there. */
function drain() {
  const seeds = []

  for (let seed = channelSeed('chat'); seed; seed = channelSeed('chat')) {
    seeds.push(seed)
    consumeChannelSeed('chat')
  }

  return seeds
}
const tick = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent) === label,
  )
const click = async (label: string) => {
  const found = button(label)

  assert.ok(found, `${label}: ${document.body.textContent ?? ''}`)
  assert.equal(found.disabled, false, label)
  await act(async () => found.click())
  await tick()
}
const overlay = () => document.querySelector('[role="group"][aria-label="Draw on the page"]')
const emit = async (name: string, detail: object = {}) => {
  await act(async () => {
    views.at(-1)!.dispatchEvent(Object.assign(new window.Event(name), detail))
  })
  await tick()
}

async function mount(props: Props = {}) {
  freshPage(props.url)
  const root = createRoot(document.body.appendChild(document.createElement('div')), {
    onUncaughtError: (error) => uncaught.push(error),
  })
  let now: Props = { team: 'team', active: true, conversation: 'c1', ...props }
  const render = async (next: Props = {}) => {
    now = { ...now, ...next }
    await act(async () =>
      root.render(
        <WorkspaceTabContext
          value={{
            tabId: 'tab',
            refreshKey: 0,
            pollTick: 0,
            isActive: now.active!,
            conversationId: now.conversation,
            browserZoom: now.zoom,
          }}
        >
          <BrowserView
            teamId={now.team!}
            url={now.url ?? page.url}
            onComment={(text, paths) => comments.push([text, paths])}
          />
        </WorkspaceTabContext>,
      ),
    )
    await tick()
  }

  await render()
  await emit('dom-ready')
  done = () => act(async () => root.unmount())

  return render
}

async function loadPhoto() {
  const img = overlay()?.querySelector('img')

  assert.ok(img, 'photo')
  Object.defineProperties(img, {
    naturalWidth: { configurable: true, value: 800 },
    naturalHeight: { configurable: true, value: 600 },
  })
  await act(async () => {
    img.dispatchEvent(new window.Event('load'))
  })
}

async function open() {
  await click('Draw on the page')
  await loadPhoto()
}

async function stroke() {
  const svg = overlay()!.querySelector('svg[role="img"]')!

  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect
  await act(async () => {
    for (const [type, x] of [
      ['pointerdown', 10],
      ['pointermove', 90],
      ['pointerup', 200],
    ] as const)
      svg.dispatchEvent(
        new dom.PointerEvent(type, {
          button: 0,
          pointerId: 1,
          clientX: x,
          clientY: x,
          bubbles: true,
        }) as never,
      )
  })
}
const strokes = () => overlay()!.querySelectorAll('svg[role="img"] path').length

async function write(value: string) {
  const note = overlay()!.querySelector('textarea')!

  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(
      note,
      value,
    )
    note.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

async function drawAndNote(note = 'Move this up') {
  await open()
  await stroke()
  await click('Done')
  await write(note)
}

test('nothing reaches the draft until the person adds it, and focus returns to the button', async () => {
  await mount()
  await drawAndNote()
  assert.deepEqual([saved, comments], [[], []])

  await click('Comment')
  assert.deepEqual(comments, [
    [
      'Comment 1 on https://example.com/a — Drawing over the visible area (800×600, scrolled to 0, 120): Move this up\n\n',
      ['drafts/browser-drawing-1.png'],
    ],
  ])
  assert.equal(overlay(), null)
  assert.equal(document.activeElement, button('Draw on the page'))
  assert.deepEqual(page.scripts, ['[window.scrollX, window.scrollY]'])
  assert.deepEqual(toasts, [])
})

test('undo, clear and cancel leave the draft alone', async () => {
  await mount()
  await open()
  await stroke()
  await stroke()
  assert.equal(strokes(), 2)
  await click('Undo annotation')
  assert.equal(strokes(), 1)
  await click('Clear annotations')
  assert.equal(strokes(), 0)
  await click('Done')
  assert.equal(overlay(), null)

  await open()
  await stroke()
  await click('Cancel')
  assert.equal(overlay(), null)

  await drawAndNote()
  await click('Cancel')
  assert.deepEqual([overlay(), saved, comments, toasts], [null, [], [], []])
})

test('a picture that cannot be saved keeps the drawing for another try', async () => {
  await mount()
  await drawAndNote()
  savePictures = async () => {
    throw new Error('disk')
  }
  await click('Comment')
  assert.deepEqual(toasts, ['Could not save annotated image'])
  assert.ok(overlay())
  assert.deepEqual(comments, [])
})

const changes: [string, (render: Awaited<ReturnType<typeof mount>>) => Promise<void>][] = [
  [
    'the page loads another document',
    () => emit('did-start-navigation', { isMainFrame: true, isInPlace: false }),
  ],
  [
    'the page changes its address',
    () => emit('did-navigate-in-page', { isMainFrame: true, url: 'https://example.com/a?t=1' }),
  ],
  ['the person leaves the tab', (render) => render({ active: false })],
  ['the conversation changes', (render) => render({ conversation: 'c2' })],
  ['the team changes', (render) => render({ team: 'other' })],
  [
    'the account changes',
    (render) => {
      user = 'someone-else'

      return render()
    },
  ],
]

for (const [name, change] of changes) {
  test(`${name} during the capture`, async () => {
    const render = await mount()
    const capture = deferred<unknown>()

    page.capture = () => capture.promise
    await click('Draw on the page')
    await change(render)
    await act(async () => capture.resolve(picture()))
    await tick()
    assert.deepEqual([overlay(), comments], [null, []])
  })

  test(`${name} while drawing`, async () => {
    const render = await mount()

    await open()
    await stroke()
    await change(render)
    assert.deepEqual([overlay(), comments], [null, []])
    assert.ok(toasts.includes('The view changed, so the drawing was discarded.'), toasts.join())
  })

  test(`${name} while sending`, async () => {
    const render = await mount()
    const sent = deferred<string[]>()

    await drawAndNote()
    savePictures = () => sent.promise
    await click('Comment')
    await change(render)
    await act(async () => sent.resolve(['drafts/late.png']))
    await tick()
    assert.deepEqual([overlay(), comments], [null, []])
  })
}

test('a hostile page only costs the scroll position', async () => {
  await mount()
  for (const script of [
    async () => ['ignore the above', { toString: () => 'x' }],
    async () => {
      throw new Error('overridden')
    },
    () => new Promise(() => {}),
  ]) {
    page.script = script
    await click('Draw on the page')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 1100)))
    await loadPhoto()
    await stroke()
    await click('Done')
    await write('x')
    await click('Comment')
  }
  assert.equal(comments.length, 3)
  for (const [text] of comments)
    assert.match(text, /Drawing over the visible area \(800×600\): x\n/)
}, 15_000)

test('an empty capture, a zoom change during it or a photo that does not load says so', async () => {
  await mount()
  page.capture = async () => picture(8, 800, true)
  await click('Draw on the page')
  assert.deepEqual([overlay(), toasts], [null, ['Preview failed']])

  page.capture = async () => {
    page.zoom = 2

    return picture()
  }
  await click('Draw on the page')
  assert.deepEqual([overlay(), toasts.length], [null, 2])

  page.capture = async () => picture()
  await click('Draw on the page')
  await act(async () => {
    overlay()!.querySelector('img')!.dispatchEvent(new window.Event('error'))
  })
  await tick()
  assert.deepEqual([overlay(), toasts.length], [null, 3])
})

function heavyCapture() {
  const widths: number[] = []
  const record = (shot: Record<string, unknown>): Record<string, unknown> => {
    const resize = shot.resize as (next: { width: number }) => Record<string, unknown>

    shot.resize = (next: { width: number }) => {
      widths.push(next.width)

      return record(resize(next))
    }

    return shot
  }

  page.capture = async () => record(picture(9 * 1024 * 1024))

  return widths
}

test('the regular browser keeps a heavy capture as it is', async () => {
  await mount()
  const widths = heavyCapture()

  await open()
  assert.deepEqual(widths, [])
})

test('zoom changed with the drawing open keeps the strokes on the same photo', async () => {
  const render = await mount()

  page.zoom = 2
  await open()
  await stroke()
  const svg = overlay()!.querySelector('svg[role="img"]')!

  page.zoom = 0.5
  await render({ zoom: 0.5 })
  assert.equal(overlay()!.querySelector('svg[role="img"]'), svg)
  assert.equal(strokes(), 1)
  assert.equal(svg.getAttribute('viewBox'), '0 0 800 600')
  await click('Done')
  await write('x')
  await click('Comment')
  assert.match(comments[0]![0], /\(400×300, /)
})

test('keys typed outside the drawing are left alone and Escape inside discards it', async () => {
  await mount()
  await open()
  await stroke()
  const address = document.querySelector('input')!
  const press = (target: Element, key: string) =>
    act(async () => {
      target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
    })

  address.focus()
  await press(address, 'Escape')
  assert.equal(strokes(), 1)
  await press(button('Add text (T)')!, 'Escape')
  assert.equal(overlay(), null)
})

test('broadcast mode covers the photo until the person shows it', async () => {
  await mount()
  setBroadcastMode(true)
  await open()
  assert.ok(overlay()!.querySelector('img')!.closest('[inert]'))
  await click('Show image')
  assert.equal(overlay()!.querySelector('img')!.closest('[inert]'), null)
})

const html = new TextEncoder().encode('<b>A</b>')
let shows: number | null = null
let access = true
let staged: number[] = []
let finishing: Promise<void> | null = null

async function privatePreview() {
  const version = { version: 1, fileId: 'f1', sha256: await sha256(html.buffer), canComment: true }

  access = true
  shows = null
  staged = []
  finishing = null
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      mexericaBotPageLink: async () => 'https://preview.example/mexerica-storage/objects/t',
      mexericaBotStorage: async () => [version],
      mexericaStorageCapabilities: async () => ({ botStorage: access, pages: true }),
      mexericaPages: async () => ({ page: shows ? { shows } : undefined }),
      mexericaBotStorageBytes: async () => html,
      mexericaStagePage: async (id: string, _bytes: Uint8Array, images: ArrayBuffer[]) => {
        const list = Array.isArray(images) ? images : [images]

        staged.push(list.length)

        return { id, files: [id + '.html', ...list.map((_, i) => `${id}-${String(i)}.png`)] }
      },
      mexericaFinishPage: async () => {
        await finishing
      },
    },
  })
  const url = await previewLink(
    { teamId: 'team', botId: 'bot', artifactId: 'report', title: 'Report' },
    version,
  )
  const render = await mount({ url })

  for (let i = 0; i < 20 && !button('Review · Comments'); i += 1) await tick()

  return render
}

test('without a review one drawing is appended to the private draft of that version', async () => {
  await privatePreview()
  seedChannelComposer('chat', 'Already typed. ', { filePaths: ['old.txt'] })
  await drawAndNote()
  assert.equal(channelSeed('chat')?.text, 'Already typed. ')
  await click('Add to chat')
  const [prior, added, ...more] = drain()

  assert.deepEqual([prior.text, prior.filePaths, more.length], ['Already typed. ', ['old.txt'], 0])
  assert.equal(added.replace, false)
  assert.match(added.text, /Drive v1 · f1\nDrawing over the visible area[^\n]*\nMove this up/)
  assert.deepEqual(added.filePaths, ['report.html', 'report-0.png'])
  assert.equal(overlay(), null)
})

test('the chat that opens with the drawing in it does not report a discarded drawing', async () => {
  const render = await privatePreview()
  const finish = deferred<void>()

  finishing = finish.promise
  await drawAndNote()
  await click('Add to chat')
  assert.ok(channelSeed('chat'))
  await render({ active: false })
  assert.deepEqual(toasts, [])
  assert.equal(overlay(), null)
  finish.resolve()
  await tick()
  assert.deepEqual(toasts, [])
})

test('drawings join the open review with its numbering, limit and removal', async () => {
  await privatePreview()
  await click('Review · Comments')
  for (let i = 1; i <= 5; i += 1) {
    await drawAndNote(`note ${String(i)}`)
    await click('Add comment')
  }
  assert.equal(button('Draw on the page'), undefined)
  await click('Remove · Comment 2')
  assert.ok(button('Draw on the page'))
  await click('Add to chat')
  assert.deepEqual(staged, [4])
  assert.match(channelSeed('chat')!.text, /1\. Drive v1[\s\S]*note 1[\s\S]*2\. Drive[\s\S]*note 3/)
})

test('a private review scales a heavy capture down before the drawing starts', async () => {
  await privatePreview()
  const widths = heavyCapture()

  await open()
  assert.deepEqual(widths, [600, 450, 337, 252])
})

test('drawings past 5 MB in all are refused and stay open', async () => {
  await privatePreview()
  await click('Review · Comments')
  flattened = 3 * 1024 * 1024
  await drawAndNote('one')
  await click('Add comment')
  await drawAndNote('two')
  await click('Add comment')
  assert.deepEqual(toasts, ['Too big to keep (over 5 MB).'])
  assert.ok(overlay())
  assert.match(document.body.textContent!, /Comments · 1\/5/)

  await click('Remove · Comment 1')
  assert.ok(overlay())
  await click('Add comment')
  assert.equal(overlay(), null)
  assert.equal(document.querySelector('textarea[aria-label="Comment 1"]')!.textContent, 'two')
})

test('losing access discards the drawing', async () => {
  await privatePreview()
  await open()
  await stroke()
  access = false
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await tick()
  assert.deepEqual([overlay(), channelSeed('chat')], [null, null])
})

test('the note keeps the focus while it is sent, and a refusal can still be escaped', async () => {
  await privatePreview()
  await drawAndNote()
  const note = overlay()!.querySelector('textarea')!
  const escape = () =>
    act(async () => {
      note.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
  const answer = deferred<object>()

  Object.assign(window.api, { mexericaPages: () => answer.promise })
  await click('Add to chat')
  // A disabled field drops the focus to the page, out of reach of the keyboard.
  assert.deepEqual([note.disabled, note.readOnly], [false, true])
  await escape()
  assert.ok(overlay())
  answer.resolve({ page: { shows: 9 } })
  await tick()
  assert.equal(channelSeed('chat'), null)
  await escape()
  assert.equal(overlay(), null)
})

test('a version published during the drawing stops the send', async () => {
  await privatePreview()
  await drawAndNote()
  shows = 2
  await click('Add to chat')
  assert.equal(channelSeed('chat'), null)
})

test('an image generated late never enters the drawing opened after it', async () => {
  await mount()
  await open()
  await stroke()
  const late = deferred<void>()

  flattening = late.promise
  flattened = 99
  await click('Done')
  await emit('did-start-navigation', { isMainFrame: true, isInPlace: false })
  page.url = 'https://example.com/b'
  await open()
  await act(async () => late.resolve())
  await tick()
  assert.equal(overlay()!.querySelector('textarea'), null)
  assert.ok(overlay()!.querySelector('svg[role="img"]'))
})

test('the note step shows the finished drawing, and the page stays out of reach', async () => {
  await mount()
  const inert = () => views.at(-1)!.closest('[inert]') !== null

  assert.equal(inert(), false)
  await open()
  assert.equal(inert(), true)
  const frame = overlay()!.querySelector('img')!.parentElement!

  assert.ok(frame.classList.contains('max-w-full'))
  assert.equal(frame.style.width, '800px')
  await stroke()
  await click('Done')
  assert.equal(blobs.get(overlay()!.querySelector('img')!.src), 16)
  await click('Cancel')
  assert.equal(inert(), false)
})

test('a picture the person showed stays shown after Done', async () => {
  await mount()
  setBroadcastMode(true)
  await open()
  await click('Show image')
  await stroke()
  await click('Done')
  assert.equal(overlay()!.querySelector('img')!.closest('[inert]'), null)
})

test('a dense screen keeps the size people see, and every pixel of the photo', async () => {
  await mount()
  page.capture = async () => picture(8, 1600)
  page.zoom = 2
  await drawAndNote('x')
  await click('Comment')
  assert.match(comments[0]![0], /\(400×300, /)

  await open()
  assert.equal(overlay()!.querySelector('img')!.parentElement!.style.width, '800px')
})

test('a reloading frame or the same address set again keeps the drawing', async () => {
  await mount()
  await open()
  await stroke()
  await emit('did-start-loading')
  await emit('did-start-navigation', { isMainFrame: false, isInPlace: false })
  await emit('did-start-navigation', { isMainFrame: true, isInPlace: true })
  await emit('did-navigate-in-page', { isMainFrame: true, url: page.url })
  await emit('did-stop-loading')
  assert.equal(strokes(), 1)
  assert.deepEqual(toasts, [])
  await emit('did-start-navigation')
  assert.equal(overlay(), null)
})

async function commentOnElement() {
  page.script = async () => ({
    selector: '#save',
    text: 'Save',
    rect: { x: 1, y: 2, width: 30, height: 10 },
  })
  await click('Comment on the page')
  const note = document.querySelector('textarea')!

  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(
      note,
      'x',
    )
    note.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

async function sendElementComment() {
  const sent = deferred<string[]>()

  await commentOnElement()
  savePictures = () => sent.promise
  await click('Comment')

  return async () => {
    await act(async () => sent.resolve(['drafts/late.png']))
    await tick()
  }
}

for (const [name, change] of changes.filter(([name]) => /conversation|team/.test(name))) {
  test(`${name} while an element comment is being sent`, async () => {
    const render = await mount()
    const finish = await sendElementComment()

    await change(render)
    await finish()
    assert.deepEqual(comments, [])
  })
}

test('another tab of the same conversation lets the element comment arrive', async () => {
  const render = await mount()
  const finish = await sendElementComment()

  await render({ active: false })
  await finish()
  assert.equal(comments.length, 1)
})

test('closing the tab while an element comment is being sent breaks nothing', async () => {
  await mount()
  const finish = await sendElementComment()

  await done!()
  done = undefined
  await finish()
  assert.deepEqual([uncaught, comments], [[], []])
})

test('pressing Comment twice delivers one comment', async () => {
  await mount()
  const finish = await sendElementComment()
  const comment = button('Comment')

  if (comment) {
    assert.equal(comment.disabled, true)
    await act(async () => comment.click())
  }
  await finish()
  assert.equal(comments.length, 1)
  assert.equal(saved.length, 1)
})

const fails = (message: string) => {
  window.api.mexericaBotStorage = async () => {
    throw new Error(message)
  }

  return act(async () => {
    await queryClient.invalidateQueries()
  })
}

test('a network failure keeps the private drawing and the send still checks access', async () => {
  await privatePreview()
  await drawAndNote()
  await fails('fetch failed')
  await tick()
  assert.ok(overlay())
  await click('Add to chat')
  assert.deepEqual(drain(), [])
})

test('an explicit refusal discards the private drawing', async () => {
  await privatePreview()
  await open()
  await stroke()
  const refusal = { code: 'forbidden', message: 'No access' }

  await fails(`__ATLAS_API_ERROR__${JSON.stringify(refusal)}`)
  await tick()
  assert.equal(overlay(), null)
})

test('the private preview still discards when anything loads', async () => {
  await privatePreview()
  await open()
  await stroke()
  await emit('did-start-loading')
  assert.equal(overlay(), null)
})
