import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

let resolve: () => Promise<unknown> = () => Promise.reject(new Error('unset'))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { api } = await import('../../api')

Object.assign(api, { fileTransferResolve: () => resolve() })
const { ReplyImage } = await import('../../components/agent/ReplyImage')
const { createRoot } = await import('react-dom/client')

const group = (fileName: string, contentType: string, imagePreview?: string) => () =>
  Promise.resolve({
    id: 'group-1',
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    files: [
      {
        id: 'f',
        fileName,
        contentType,
        status: 'ready',
        size: 1,
        downloadUrl: `https://example.test/${fileName}`,
        imagePreview,
      },
    ],
  })

async function rendered(fetch: () => Promise<unknown>, alt?: string) {
  resolve = fetch
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(ReplyImage, { groupId: 'group-1', teamId: 'team-1', alt }))
    await new Promise((done) => setTimeout(done, 0))
  })

  return { container, unmount: () => act(() => root.unmount()) }
}

test('an image a Bot cites shows whole at the message width, named by its caption', async () => {
  const { container, unmount } = await rendered(
    group('antes-e-depois.png', 'image/png'),
    'Antes e depois da tela',
  )
  const img = container.querySelector('img')

  assert.ok(img)
  assert.equal(img.getAttribute('alt'), 'Antes e depois da tela')
  assert.match(img.className, /object-contain/)
  assert.match(img.className, /max-w-full/)
  assert.doesNotMatch(img.className, /h-20|w-20|object-cover/)
  assert.equal(
    container.querySelector('button')?.getAttribute('aria-label'),
    'Preview Antes e depois da tela',
  )
  await unmount()
})

test('a lightweight image is displayed until opening the original', async () => {
  const src = 'data:image/webp;base64,YQ=='
  const url = 'https://example.test/sample.png'
  const { container, unmount } = await rendered(group('sample.png', 'image/png', src))
  const inline = container.querySelector('img')

  assert.equal(inline?.getAttribute('src'), src)
  await act(async () => inline?.closest('button')?.click())
  assert.ok(dom.document.querySelector(`[role="dialog"] img[src="${url}"]`))
  await unmount()
})

test('without a caption the file name names it', async () => {
  const { container, unmount } = await rendered(group('fluxo.png', 'image/png'))

  assert.equal(container.querySelector('img')?.getAttribute('alt'), 'fluxo.png')
  await unmount()
})

test('a video the Bot cites keeps its square preview', async () => {
  const { container, unmount } = await rendered(group('tour.mp4', 'video/mp4'))

  assert.doesNotMatch(container.innerHTML, /object-contain/)
  await unmount()
})
