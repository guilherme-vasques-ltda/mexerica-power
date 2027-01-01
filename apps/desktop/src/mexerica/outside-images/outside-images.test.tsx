import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://web.example.test/' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

// As the web client builds it (web/outside-images.ts).
mock.module('./where', () => ({ OUTSIDE_IMAGES: 'new-tab' }))
const { MarkdownImage } = await import('../../components/agent/ReplyImage')
const { ImageLinkPreview } = await import('../chat/ImageLinkPreview')
const { RemoteImagesNotice } = await import('../mail/RemoteImagesNotice')
const { createRoot } = await import('react-dom/client')

async function shown(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  await act(async () => {
    createRoot(container as unknown as HTMLElement).render(node)
  })

  return container
}

test('in the browser, another site’s picture is a link that takes nothing of this page along', async () => {
  const src = 'https://photos.example.net/cake.png?id=1'
  const container = await shown(createElement(MarkdownImage, { src, alt: 'cake' }))
  const link = container.querySelector('a')

  assert.equal(container.querySelectorAll('img, button').length, 0)
  assert.equal(link?.getAttribute('href'), src)
  assert.equal(link?.getAttribute('target'), '_blank')
  assert.equal(link?.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(link?.getAttribute('referrerpolicy'), 'no-referrer')
  assert.match(container.textContent ?? '', /photos\.example\.net.*another tab/u)
})

test('in the browser, pictures of this page still show in place', async () => {
  const container = await shown(
    createElement(MarkdownImage, { src: 'data:image/png;base64,AAAA', alt: 'ok' }),
  )

  assert.equal(container.querySelectorAll('img').length, 1)
})

test('in the browser, a link to a picture has no preview to hover', async () => {
  const container = await shown(
    createElement(ImageLinkPreview, { href: 'https://photos.example.net/a.png' }, 'photo'),
  )

  assert.equal(container.innerHTML, 'photo')
})

test('in the browser, an email’s notice says where its pictures can be seen', async () => {
  const container = await shown(createElement(RemoteImagesNotice, { onShow: () => undefined }))

  assert.equal(container.querySelectorAll('button').length, 0)
  assert.match(container.textContent ?? '', /open this email in the Desktop app/u)
})
