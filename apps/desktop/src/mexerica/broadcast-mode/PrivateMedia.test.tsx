// Every covered area with made-up data: covered while broadcast mode is on, shown by its button.
import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useEffect } from 'react'

import type { ReactNode } from 'react'

const PIXEL = 'data:image/png;base64,iVBORw0KGgo='
const dom = new Window({ url: 'https://app.example.test' })

// The mode was left on: the attribute has to be there before anything renders.
dom.localStorage.setItem('mexerica.broadcast-mode.v1', '1')

class Sized {
  constructor(private measured: (entries: { contentRect: { width: number } }[]) => void) {}
  observe() {
    this.measured([{ contentRect: { width: 320 } }])
  }
  unobserve() {}
  disconnect() {}
}

class Seen {
  constructor(private seen: (entries: { isIntersecting: boolean }[]) => void) {}
  observe() {
    this.seen([{ isIntersecting: true }])
  }
  unobserve() {}
  disconnect() {}
}

Object.assign(dom, {
  IntersectionObserver: Seen,
  ResizeObserver: Sized,
  api: new Proxy(
    {
      apiUrlSync: () => 'https://api.example.test',
      claimPageZoomKeys: () => () => {},
      fileTransferReadOne: () =>
        Promise.resolve(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
      fileTransferResolve: () =>
        Promise.resolve({
          groupId: 'g',
          expiresAt: '2999-01-01T00:00:00Z',
          files: [
            {
              id: 'reply-1',
              fileName: 'secret-name.png',
              contentType: 'image/png',
              status: 'ready',
              downloadUrl: PIXEL,
            },
          ],
        }),
      mexericaBotStorageBytes: () => Promise.resolve(new Uint8Array([0x89, 0x50])),
      readImageAttachment: () => Promise.resolve({ url: PIXEL }),
      imageStudioRead: () => Promise.resolve(new Uint8Array([0x89, 0x50])),
    },
    {
      get: (api, name) =>
        Reflect.get(api, name) ??
        // Subscriptions hand back their unsubscribe; reads never answer.
        (String(name).startsWith('on') ? () => () => {} : () => new Promise(() => {})),
    },
  ),
})

const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IntersectionObserver: Seen,
  ResizeObserver: Sized,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  ChatLink: ({ children, link }: { children: ReactNode; link: string }) =>
    createElement('a', { href: link }, children),
}))

// The hover card opens at once: happy-dom cannot hover.
const passThrough = ({ children }: { children: ReactNode }) => createElement('div', null, children)

mock.module('@base-ui/react/preview-card', () => ({
  PreviewCard: {
    Root: ({
      children,
      onOpenChange,
    }: {
      children: ReactNode
      onOpenChange: (open: boolean) => void
    }) => {
      useEffect(() => onOpenChange(true), [onOpenChange])

      return createElement('div', null, children)
    },
    Trigger: passThrough,
    Portal: passThrough,
    Positioner: passThrough,
    Popup: passThrough,
  },
}))
mock.module('../../hooks/useTheme', () => ({ useTheme: () => ({ resolved: 'light' }) }))

const { getBroadcastMode, setBroadcastMode } = await import('./broadcastStore')
const attributeAtLoad = dom.document.documentElement.hasAttribute('data-private-media')

const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { useHideAgainOnChange } = await import('./privateMediaStore')
const { MarkdownImage, ReplyImage } = await import('../../components/agent/ReplyImage')
const { LocalPreviewCard } = await import('../../components/agent/panel/LocalPreviewCard')
const { localPreviewSnapshots } = await import('../../components/agent/panel/localPreviewSnapshots')
const { CardConversationContext } = await import('../../components/agent/panel/connectCardContext')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { OptionPicture } = await import('../option-images/OptionPicture')
const { OutputImage } = await import('../work-delivery/OutputImage')
const { ImageOrderCard } = await import('../images/ImageOrderCard')
const { ImageLinkPreview } = await import('../chat/ImageLinkPreview')
const { ChatImagePreview } = await import('../chat-images/ChatImagePreview')
const { ChatImageReferenceThumb } = await import('../chat-images/ChatImageReferencePicker')
const { MediaPreview } = await import('../../components/agent/panel/MediaPreview')
const { ImageAttachmentThumb } = await import('../../components/agent/panel/messageInline')
const { ImageLightbox } = await import('../../components/agent/panel/ImageLightbox')
const { FilePreviewFrame } = await import('../../components/agent/artifacts/FilePreviewFrame')
const { ArtifactFrame } = await import('../../components/agent/artifacts/ArtifactFrame')
const { ArtifactPreview } = await import('../../components/agent/artifacts/ArtifactPreview')
const { VisualizeFrame } = await import('../../components/agent/visualize/VisualizeFrame')
const { WideReplyImage } = await import('../chat/WideReplyImage')
const { SvgButton } = await import('../svg-frame/SvgButton')
const { LinkPreviewCard } = await import('../chat-ui/LinkPreview')
const { MapBlockCard } = await import('../chat-ui/MapBlock')
const { AnswerFilesRow } = await import('../decision-answer-files/AnswerFilesRow')
const { AlbumThumbnail } = await import('../work-delivery/AlbumThumbnail')
const { RuntimeContentPreview, RuntimeMediaPreview } =
  await import('../../views/runtimeFilePreviews')
const { ReviewNotes } = await import('../prototypes/ReviewNotes')
const { ReviewImage } = await import('../video-review/ReviewImage')

const { BrowserFrame } = await import('../browser-live/BrowserFrame')

const browserFrame = (session: string, id = 1) => {
  const tab = { id, dockTab: 'page', origin: 'https://shop.example', profile: 'p', paused: false }

  Object.assign(dom.api, {
    browserLive: (request: { id: number }) =>
      Promise.resolve({ tabs: [{ ...tab, id: request.id }], frame: PIXEL }),
  })

  return createElement(BrowserFrame, {
    key: `${session}:${id}`,
    session,
    team: 'team',
    tab: { ...tab, step: 'look' },
  })
}

const { PreviewVideo } = await import('../chat-ui/PreviewVideo')
const { PdfView } = await import('../../views/PdfView')
const { AttachmentChips } = await import('../../components/agent/panel/composerAttachments')
const { S3ObjectPreviewPanel } = await import('../../views/cloud/s3-object-preview')

const { ScreenshotPicker } = await import('../support/ScreenshotPicker')

const screenshots = (count: number) =>
  createElement(ScreenshotPicker, {
    shots: Array.from({ length: count }, (_, i) => ({
      id: `shot-${i}`,
      base64: '',
      url: PIXEL,
      marked: true,
    })),
    budget: 1,
    disabled: false,
    onChange: nothing,
  })

const s3Panel = () =>
  createElement(S3ObjectPreviewPanel, {
    scope: 's',
    bucket: { name: 'b' } as never,
    object: { key: 'secret-name.png', size: 1 } as never,
    onClose: nothing,
    onDownload: nothing,
    getDownloadUrl: () => Promise.resolve(PIXEL),
  })

const VIDEO = 'data:video/mp4;base64,AAAA'

/** What each area's button calls its item; the rest are images. */
const KINDS: Record<string, string> = {
  'video still': 'video',
  'viewer video': 'video',
  'runtime video': 'video',
  'preview video': 'video',
  'viewer pdf': 'document',
  'runtime pdf': 'document',
  'agent browser frame': 'preview',
  'file preview frame': 'preview',
  'artifact frame': 'preview',
  'artifact card preview': 'preview',
  visualization: 'preview',
  'link preview': 'preview',
  'local preview card': 'preview',
}

const file = (name: string, contentType: string) =>
  ({ id: `id-${name}`, fileName: name, contentType, downloadUrl: PIXEL }) as never
const nothing = () => {}
const preview = (name: string, extra: object) =>
  createElement(MediaPreview, {
    file: file(name, 'x'),
    onOpen: nothing,
    onError: nothing,
    ...(extra as { kind: 'image' }),
  })

const AREAS: [string, () => ReactNode][] = [
  ['agent browser frame', () => browserFrame('chat')],
  [
    'runtime video',
    () =>
      createElement(RuntimeMediaPreview, {
        media: { kind: 'video', url: VIDEO } as never,
        fileName: 'secret-name',
      }),
  ],
  [
    'preview video',
    () => createElement(PreviewVideo, { id: 'clip', src: VIDEO, name: 'secret-name' }),
  ],
  ['s3 object image', s3Panel],
  ['support report screenshot', () => screenshots(1)],
  ['markdown image', () => createElement(MarkdownImage, { src: PIXEL, alt: 'secret-name' })],
  [
    'cited reply image',
    () =>
      createElement(WideReplyImage, {
        url: PIXEL,
        name: 'secret-name',
        onOpen: nothing,
        onError: nothing,
      }),
  ],
  ['media image', () => preview('secret-name', { kind: 'image' })],
  ['video still', () => preview('secret-name', { kind: 'video' })],
  [
    'attachment thumbnail',
    () => createElement(ImageAttachmentThumb, { url: PIXEL, fileName: 'secret-name' }),
  ],
  [
    'viewer image',
    () =>
      createElement(ImageLightbox, {
        images: [{ url: PIXEL, fileName: 'secret-name' }],
        index: 0,
        onIndexChange: nothing,
      }),
  ],
  [
    'viewer video',
    () =>
      createElement(ImageLightbox, {
        images: [{ url: PIXEL, fileName: 'secret-name', video: true }],
        index: 0,
        onIndexChange: nothing,
      }),
  ],
  ['file preview frame', () => createElement(FilePreviewFrame, { html: '<p>a</p>', title: 'a' })],
  ['artifact frame', () => createElement(ArtifactFrame, { html: '<p>b</p>', title: 'b' })],
  [
    'artifact card preview',
    () =>
      createElement(ArtifactPreview, {
        payload: { kind: 'html', content: '<p>c</p>', title: 'c' } as never,
        teamId: 'team',
      }),
  ],
  ['visualization', () => createElement(VisualizeFrame, { html: '<p>d</p>', title: 'd' })],
  [
    'svg file',
    () =>
      createElement(SvgButton, {
        source: { teamId: 'team', groupId: 'g', fileId: 'svg-1' },
        name: 'secret-name',
        className: 'size-20',
        onOpen: nothing,
      }),
  ],
  [
    'link preview',
    () =>
      createElement(LinkPreviewCard, {
        block: { type: 'link-preview', props: { url: 'https://example.test' } } as never,
        answer: { enabled: true, preview: { title: 'Page', image: PIXEL } } as never,
      }),
  ],
  [
    'map',
    () =>
      createElement(MapBlockCard, {
        block: { type: 'map', props: { pins: [{ lat: 1, lng: 1, label: 'x' }] } } as never,
        answer: { enabled: true, map: { image: PIXEL, width: 2, height: 1, zoom: 3 } } as never,
      }),
  ],
  [
    'answer file',
    () =>
      createElement(AnswerFilesRow, {
        index: 0,
        text: '',
        upload: {
          available: true,
          limit: 4,
          total: 1,
          expired: () => false,
          files: [
            { id: 'a', index: 0, name: 'secret-name.png', path: '/files/a.png', state: 'ready' },
          ],
        } as never,
      }),
  ],
  [
    'album thumbnail',
    () =>
      createElement(AlbumThumbnail, {
        teamId: 'team',
        image: {
          id: 'album-1',
          fileName: 'secret-name.svg',
          contentType: 'image/svg+xml',
        } as never,
      }),
  ],
  [
    'runtime image',
    () =>
      createElement(RuntimeContentPreview, {
        preview: { image: PIXEL },
        fileName: 'secret-name',
        teamId: 'team',
        view: 'preview',
        onStuck: nothing,
      }),
  ],
  ['reply image', () => createElement(ReplyImage, { groupId: 'g', teamId: 'team' })],
  [
    'local preview card',
    () => {
      localPreviewSnapshots.publish(
        Symbol('test'),
        { userId: 'u', teamId: 'team' },
        'http://localhost:3000/',
        { image: PIXEL, title: 'Page' },
      )

      return createElement(
        CurrentUserContext.Provider,
        { value: { id: 'u' } as never },
        createElement(LocalPreviewCard, {
          url: { href: 'http://localhost:3000/', label: 'localhost:3000' } as never,
          teamId: 'team',
        }),
      )
    },
  ],
  [
    'image order card',
    () =>
      createElement(ImageOrderCard, {
        userId: 'u',
        model: 'm',
        order: {
          id: 'o',
          botId: 'b',
          teamId: 'team',
          prompt: 'secret-name',
          size: 'square',
          width: 4,
          height: 4,
          maxCostUsd: 1,
          digest: 'd',
          state: 'ready',
          mayHaveCharged: false,
          file: { id: 'order-1', name: 'secret-name.png', type: 'image/png' },
        },
      }),
  ],
  [
    'chat image preview',
    () =>
      createElement(ChatImagePreview, {
        scope: { teamId: 'team', sessionId: 's' },
        attachment: { id: 'chat-1', createdAt: '2026-01-01T00:00:00Z' } as never,
        number: 1,
        canEdit: true,
        full: false,
        onBack: nothing,
        onEdit: nothing,
        onDeleted: () => Promise.resolve(),
      }),
  ],
  [
    'viewer pdf',
    () =>
      createElement(ImageLightbox, {
        images: [
          {
            fileName: 'secret-name.pdf',
            pdf: {
              teamId: 'team',
              groupId: 'g',
              fileId: 'pdf-1',
              size: 1,
              bytes: new Uint8Array([1]),
            },
          },
        ],
        index: 0,
        onIndexChange: nothing,
      }),
  ],
  [
    'viewer svg',
    () =>
      createElement(ImageLightbox, {
        images: [
          { fileName: 'secret-name.svg', svg: { teamId: 'team', groupId: 'g', fileId: 'svg-2' } },
        ],
        index: 0,
        onIndexChange: nothing,
      }),
  ],
  [
    'runtime pdf',
    () =>
      createElement(RuntimeMediaPreview, {
        media: { kind: 'pdf', url: PIXEL } as never,
        fileName: 'secret-name',
      }),
  ],
  [
    'page review capture',
    () =>
      createElement(ReviewNotes, {
        notes: [{ picked: {} as never, note: '', image: new ArrayBuffer(1) }],
        change: nothing,
        disabled: false,
        pick: nothing,
        ready: nothing,
      }),
  ],
  [
    'video review capture',
    () =>
      createElement(ReviewImage, {
        image: new Blob([new Uint8Array([1])]),
        change: nothing,
        disabled: false,
      }),
  ],
]

const { document } = dom
const host = () => document.body
const media = () => [...host().querySelectorAll('img, video, iframe, canvas')]
const button = (label: string) =>
  host().querySelector(`button[aria-label="${label}"]`) as unknown as HTMLButtonElement | null
const shown = (element: unknown) => Boolean((element as Element).closest('[data-media-revealed]'))

let unmount = () => {}

async function render(node: ReactNode) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  unmount = () => act(() => root.unmount())
  const draw = (next: ReactNode) =>
    act(async () => {
      root.render(createElement(QueryClientProvider, { client: queryClient }, next))
    })

  await draw(node)
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  return draw
}

const click = (element: HTMLButtonElement) => act(async () => element.click())

afterEach(async () => {
  await unmount()
  await act(async () => setBroadcastMode(true))
  await act(async () => setBroadcastMode(false))
  await act(async () => setBroadcastMode(true))
  document.body.innerHTML = ''
  queryClient.clear()
})

test('the attribute is set while the store loads, before the first render', () => {
  assert.equal(getBroadcastMode(), true)
  assert.equal(attributeAtLoad, true)
})

for (const [name, area] of AREAS) {
  test(`${name}: covered, shown and hidden again by a real button`, async () => {
    const kind = KINDS[name] ?? 'image'

    await render(area())
    const found = media()

    assert.ok(found.length > 0, 'draws media')
    for (const element of found) {
      assert.ok(element.closest('[data-private-area]'), 'inside a private area')
      assert.equal(shown(element), false)
    }
    const show = button(`Show ${kind}`)!

    assert.equal(show.type, 'button')
    assert.equal(show.closest(`a, button:not([aria-label="Show ${kind}"]), [inert]`), null)
    show.focus()
    assert.equal(document.activeElement as unknown, show)
    assert.doesNotMatch(show.outerHTML, /secret-name/)

    await click(show)
    assert.ok(media().some(shown))
    const hide = button(`Hide ${kind}`)!

    assert.equal(document.activeElement as unknown, hide, 'focus stays on the control')
    await click(hide)
    assert.equal(media().some(shown), false)
  })

  test(`${name}: untouched with the mode off`, async () => {
    await act(async () => setBroadcastMode(false))
    await render(area())

    assert.equal(document.documentElement.hasAttribute('data-private-media'), false)
    assert.equal(button('Show image'), null)
    assert.equal(button('Hide image'), null)
    assert.equal(
      host().querySelector('[inert] img, [data-media-revealed]')?.closest('[title=""]'),
      undefined,
    )
  })
}

test('a shown browser picture belongs to its conversation and tab', async () => {
  const draw = await render(browserFrame('chat', 1))

  await click(button('Show preview')!)
  assert.equal(shown(host().querySelector('img')), true)
  for (const next of [browserFrame('other', 1), browserFrame('chat', 2)]) {
    await draw(next)
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.equal(shown(host().querySelector('img')), false)
  }
})

test('a capture does not inherit the one removed before it', async () => {
  const first = { picked: {} as never, note: 'a', image: new ArrayBuffer(1) }
  const second = { picked: {} as never, note: 'b', image: new ArrayBuffer(2) }
  const notes = (rows: (typeof first)[]) =>
    createElement(ReviewNotes, {
      notes: rows,
      change: nothing,
      disabled: false,
      pick: nothing,
      ready: nothing,
    })
  const draw = await render(notes([first, second]))

  await click(button('Show image · 1')!)
  assert.equal(shown(host().querySelector('img')), true)
  await draw(notes([second]))
  assert.equal(shown(host().querySelector('img')), false)
})

test('a new capture of the same local page starts covered', async () => {
  const owner = Symbol('capture')
  const publish = (image: string) =>
    act(async () => {
      localPreviewSnapshots.publish(
        owner,
        { userId: 'u', teamId: 'team' },
        'http://localhost:4000/',
        { image, title: 'Page' },
      )
    })

  await publish(PIXEL)
  await render(
    createElement(
      CurrentUserContext.Provider,
      { value: { id: 'u' } as never },
      createElement(LocalPreviewCard, {
        url: { href: 'http://localhost:4000/', label: 'localhost:4000' } as never,
        teamId: 'team',
      }),
    ),
  )
  await click(button('Show preview')!)
  await publish(PIXEL)
  assert.equal(shown(host().querySelector('img')), true)
  await publish('data:image/png;base64,iVBORw0KGgoAAAA=')
  assert.equal(shown(host().querySelector('img')), false)
})

for (const name of ['video still', 'viewer video', 'runtime video', 'preview video']) {
  test(`${name}: a covered video loads and plays nothing, and pauses when covered again`, async () => {
    await render(AREAS.find(([area]) => area === name)![1]())
    const video = host().querySelector('video')!
    let paused = 0

    video.pause = () => {
      paused += 1
    }
    assert.equal(video.getAttribute('src'), null)
    assert.equal(video.hasAttribute('autoplay'), false)
    await click(button('Show video')!)
    assert.ok(video.getAttribute('src'))
    paused = 0
    await click(button('Hide video')!)
    assert.equal(paused, 1)
    // A media key or a script must not restart it behind the cover.
    await act(async () => {
      video.dispatchEvent(new dom.Event('play'))
    })
    assert.equal(paused, 2)
  })
}

test('with the mode off a video loads and autoplays as before', async () => {
  await act(async () => setBroadcastMode(false))
  await render(createElement(PreviewVideo, { id: 'clip', src: VIDEO }))
  const video = host().querySelector('video')!

  assert.equal(video.getAttribute('src'), VIDEO)
  assert.equal(video.hasAttribute('autoplay'), true)
})

test('the button says which of several it is', async () => {
  await render(
    createElement(ImageLightbox, {
      images: [
        { url: PIXEL, fileName: 'secret-name' },
        { url: 'https://files.test/two.png', fileName: 'secret-two' },
      ],
      index: 1,
      onIndexChange: nothing,
    }),
  )

  assert.ok(button('Show image · 2'))
})

test('captures are told apart by number', async () => {
  const note = { picked: {} as never, note: '' }

  await render(
    createElement(ReviewNotes, {
      notes: [
        { ...note, image: new ArrayBuffer(1) },
        { ...note, image: new ArrayBuffer(2) },
      ],
      change: nothing,
      disabled: false,
      pick: nothing,
      ready: nothing,
    }),
  )

  assert.ok(button('Show image · 1'))
  assert.ok(button('Show image · 2'))
})

test('the PDF header hides the file name until the document is shown', async () => {
  await render(
    createElement(PdfView, {
      source: { teamId: 'team', groupId: 'g', fileId: 'pdf-view' },
      name: 'secret-name.pdf',
    }),
  )

  assert.doesNotMatch(host().textContent, /secret-name/)
  assert.equal(host().querySelector('span[title*="secret-name"]'), null)
  await act(async () => setBroadcastMode(false))
  assert.match(host().textContent, /secret-name\.pdf/)
})

test('a deferred image chip has no tooltip naming the file', async () => {
  await render(
    createElement(AttachmentChips, {
      filePaths: ['/files/secret-name.png'],
      folderPaths: new Set<string>(),
      imageThumbs: {},
      deferredPreviewPaths: ['/files/secret-name.png'],
      onPreview: nothing,
      onRemove: nothing,
      pastes: { items: [] } as never,
    }),
  )

  assert.equal(host().querySelector('[title*="secret-name"]'), null)
  await act(async () => setBroadcastMode(false))
  assert.ok(host().querySelector('[title="/files/secret-name.png"]'))
})

test('support report screenshots are shown one at a time, by number', async () => {
  await render(screenshots(2))
  await click(button('Show image · 2')!)
  const [first, second] = [...host().querySelectorAll('img')]

  assert.equal(shown(first), false)
  assert.equal(shown(second), true)
})

const thumb = (url: string) =>
  createElement(ImageAttachmentThumb, { key: url, url, fileName: 'secret-name' })

test('the hover preview of an image link is covered and hides its file name', async () => {
  await render(
    createElement(
      ImageLinkPreview,
      { href: 'https://api.example.test/secret-name.png' },
      createElement('a', { href: 'https://api.example.test/secret-name.png' }, 'link'),
    ),
  )
  const img = document.querySelector('img')!

  assert.ok(img, 'the preview card opened')
  assert.equal(shown(img), false)
  assert.doesNotMatch(img.closest('.space-y-1\\.5')!.textContent, /secret/)
})

test('an option picture keeps its control beside the button that picks the option', async () => {
  await render(
    createElement(
      CardConversationContext.Provider,
      { value: { teamId: 'team', sessionId: 's' } as never },
      createElement(OptionPicture, {
        option: 'One',
        image: { groupId: 'g', fileId: 'option-1', contentType: 'image/png', alt: 'secret-name' },
        children: (thumbnail: ReactNode) => createElement('button', { id: 'pick' }, thumbnail),
      }),
    ),
  )
  const show = button('Show image')!

  assert.equal(show.parentElement!.closest('button'), null)
  assert.equal(shown(host().querySelector('#pick img')), false)
  await click(show)
  assert.equal(shown(host().querySelector('#pick img')), true)
})

test('a reference thumbnail stays covered until its item is shown', async () => {
  await render(
    createElement(ChatImageReferenceThumb, {
      reference: { id: 'ref-1', kind: 'gallery', previewUrl: PIXEL } as never,
    }),
  )

  assert.equal(shown(host().querySelector('img')), false)
})

test('the viewer details list its pictures covered, without their file names', async () => {
  await render(
    createElement(ImageLightbox, {
      images: [
        { url: PIXEL, fileName: 'secret-name' },
        { url: 'https://files.test/two.png', fileName: 'secret-two' },
      ],
      index: 0,
      onIndexChange: nothing,
    }),
  )
  await click(document.querySelector('button[aria-label="Details"]') as never)
  const details = document.querySelector('aside')!

  assert.doesNotMatch(details.textContent, /secret/)
  assert.equal([...details.querySelectorAll('img')].some(shown), false)
  await click(details.querySelector('button[aria-label="Show image · 1"]') as never)
  assert.match(details.textContent, /secret-name/)
  assert.equal(shown(details.querySelector('img')), true)
  assert.equal(shown(document.querySelector('[role="region"] img')), true)
})

test('an output opens in the viewer covered', async () => {
  await render(
    createElement(OutputImage, {
      teamId: 'team',
      sessionId: 's',
      groupId: 'g',
      fileId: 'out-1',
      fileName: 'drawing.svg',
      contentType: 'image/svg+xml',
      onDownload: nothing,
    }),
  )
  await click(host().querySelector('button') as never)
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  const frame = document.querySelector('[role="dialog"] iframe')!

  assert.ok(frame.closest('[data-private-area]'))
  assert.equal(shown(frame), false)
})

test('a covered thumbnail has no tooltip and its picture cannot be reached', async () => {
  await render(thumb(PIXEL))
  const img = host().querySelector('img')!

  assert.ok(img.closest('[inert]'))
  assert.equal(host().querySelector('[title="secret-name"]'), null)
  await click(button('Show image')!)
  assert.equal(img.closest('[inert]'), null)
  assert.ok(host().querySelector('[title="secret-name"]'))
})

test('showing an image opens neither the link around it nor the viewer', async () => {
  let followed = 0

  await render(
    createElement(
      'a',
      {
        href: '#next',
        onClick: () => {
          followed += 1
        },
      },
      createElement(MarkdownImage, { src: PIXEL }),
    ),
  )
  await click(button('Show image')!)

  assert.equal(followed, 0)
  assert.equal(document.querySelector('[role="dialog"]'), null)
})

test('an image that arrives later starts covered, and one file is shared with the viewer', async () => {
  const draw = await render([thumb('https://files.test/one.png')])

  await click(button('Show image')!)
  await draw([thumb('https://files.test/one.png'), thumb('https://files.test/two.png')])
  const [first, second] = [...host().querySelectorAll('img')]

  assert.equal(shown(first), true)
  assert.equal(shown(second), false)

  await draw([
    thumb('https://files.test/one.png'),
    createElement(ImageLightbox, {
      key: 'viewer',
      images: [{ url: 'https://files.test/one.png', fileName: 'one' }],
      index: 0,
      onIndexChange: nothing,
    }),
  ])
  assert.equal(shown(document.querySelector('[role="dialog"] img')), true)
})

test('turning the mode off and on covers again', async () => {
  await render(thumb(PIXEL))
  await click(button('Show image')!)
  await act(async () => setBroadcastMode(false))
  await act(async () => setBroadcastMode(true))

  assert.equal(shown(host().querySelector('img')), false)
  assert.ok(button('Show image'))
})

for (const changed of ['account', 'team', 'conversation']) {
  test(`changing the ${changed} covers again`, async () => {
    const Scope = ({ scope }: { scope: string[] }) => {
      useHideAgainOnChange(...scope)

      return thumb(PIXEL)
    }
    const scope = ['account', 'team', 'conversation']
    const draw = await render(createElement(Scope, { scope }))

    await click(button('Show image')!)
    await draw(
      createElement(Scope, {
        scope: scope.map((part) => (part === changed ? `other-${part}` : part)),
      }),
    )
    assert.equal(shown(host().querySelector('img')), false)
  })
}

test('an image that fails to load stays covered, and its failure path still runs', async () => {
  let failed = 0

  await render(
    createElement(WideReplyImage, {
      url: 'https://files.test/broken.png',
      name: 'secret-name',
      onOpen: nothing,
      onError: () => {
        failed += 1
      },
    }),
  )
  await act(async () => {
    host().querySelector('img')!.dispatchEvent(new dom.Event('error'))
  })

  assert.equal(failed, 1)
  assert.equal(shown(host().querySelector('img')), false)
})

test('an external image still waits for its load click, and loading does not show it', async () => {
  await render(createElement(MarkdownImage, { src: 'https://elsewhere.example.net/a.png' }))
  assert.equal(host().querySelector('img'), null)
  assert.equal(button('Show image'), null)

  await click(host().querySelector('button') as unknown as HTMLButtonElement)

  assert.ok(host().querySelector('img'))
  assert.equal(shown(host().querySelector('img')), false)
})
