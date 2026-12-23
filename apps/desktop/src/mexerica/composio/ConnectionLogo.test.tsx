import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CatalogPage } from './contract'

const lookups: unknown[] = []
const page: CatalogPage = {
  items: [
    {
      slug: 'miro',
      name: 'Miro',
      description: 'Miro is a whiteboard.',
      logoUrl: 'https://logos.example.com/miro.svg',
      authState: 'composio_managed',
    },
  ],
  nextCursor: null,
}
const windowApi = {
  atlasCatalogServices: async (query: unknown) => {
    lookups.push(query)

    return page
  },
}

const { ConnectionLogo } = await import('./ConnectionLogo')
const { queryClient } = await import('../../lib/query/client')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

async function render(
  rows: { toolkit: string; name: string; logoUrl?: string | null; lazyImage?: boolean }[],
) {
  queryClient.clear()
  lookups.length = 0
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        rows.map((row, index) =>
          createElement(
            'div',
            { key: index, 'data-row': row.toolkit },
            createElement(ConnectionLogo, { teamId: 'team', ...row }),
          ),
        ),
      ),
    ),
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

  return { container, unmount: () => act(() => root.unmount()) }
}

test('a connection row without a logo gets the catalog logo, looked up once per service', async () => {
  const view = await render([
    { toolkit: 'miro', name: 'Miro' },
    { toolkit: 'miro', name: 'Miro' },
  ])
  const images = [...view.container.querySelectorAll('img')]

  assert.equal(images.length, 2)
  for (const image of images) {
    assert.equal(image.getAttribute('src'), 'https://logos.example.com/miro.svg')
    assert.equal(image.getAttribute('referrerpolicy'), 'no-referrer')
  }
  assert.equal(lookups.length, 1)
  await view.unmount()
})

test('a service with a native card gets the app logo, with no catalog lookup', async () => {
  const view = await render([{ toolkit: 'gmail', name: 'Gmail' }])

  assert.equal(view.container.querySelector('img')?.getAttribute('src'), '/gmail.svg')
  assert.equal(lookups.length, 0)
  await view.unmount()
})

test('listed logos load lazily, and a known missing logo does not query again', async () => {
  const view = await render([
    { toolkit: 'miro', name: 'Miro', logoUrl: null, lazyImage: true },
    {
      toolkit: 'acme',
      name: 'Acme',
      logoUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      lazyImage: true,
    },
  ])
  const missing = view.container.querySelector('[data-row="miro"]')
  const image = view.container.querySelector('img')

  assert.equal(lookups.length, 0)
  assert.equal(missing?.textContent, 'M')
  assert.equal(image?.getAttribute('loading'), 'lazy')
  assert.equal(image?.getAttribute('decoding'), 'async')
  assert.equal(image?.getAttribute('alt'), '')
  await view.unmount()
})

test('an image that fails to load falls back to the initial', async () => {
  const view = await render([{ toolkit: 'miro', name: 'Miro' }])
  const image = view.container.querySelector('img')

  assert.ok(image)
  await act(async () => {
    image.dispatchEvent(new view.container.ownerDocument.defaultView!.Event('error'))
  })
  assert.equal(view.container.querySelector('img'), null)
  assert.equal(view.container.textContent, 'M')
  await view.unmount()
})

test('a logo gets a background only on the theme the server says it disappears on', async () => {
  const at = 'https://api.example.test/composio-catalog/logos'
  const view = await render([
    { toolkit: 'intercom', name: 'Intercom', logoUrl: `${at}/intercom?v=1&tone=dark` },
    { toolkit: 'mapflow', name: 'Mapflow', logoUrl: `${at}/mapflow?v=1&tone=light` },
    { toolkit: 'miro', name: 'Miro', logoUrl: `${at}/miro?v=1` },
  ])
  const plates = (row: string) =>
    view.container
      .querySelector(`[data-row="${row}"] img`)
      ?.className.split(' ')
      .filter((name) => name.includes('bg-'))

  assert.deepEqual(plates('intercom'), ['dark:bg-white'])
  assert.deepEqual(plates('mapflow'), ['bg-black', 'dark:bg-transparent'])
  assert.deepEqual(plates('miro'), [])
  await view.unmount()
})

test('a logo shows on a neutral square while it loads, and the square goes once it has', async () => {
  const view = await render([
    {
      toolkit: 'acme',
      name: 'Acme',
      logoUrl: 'https://logos.example.test/acme.png',
      lazyImage: true,
    },
    { toolkit: 'miro', name: 'Miro', logoUrl: null },
  ])
  const frame = () => view.container.querySelector('[data-row="acme"] [data-logo]')
  const image = view.container.querySelector('img')

  assert.equal(frame()?.getAttribute('data-logo'), 'loading')
  assert.ok(frame()?.className.includes('bg-state-hover'))
  assert.ok(image?.className.includes('opacity-0'))
  await act(async () => {
    image?.dispatchEvent(new view.container.ownerDocument.defaultView!.Event('load'))
  })
  assert.equal(frame()?.getAttribute('data-logo'), 'loaded')
  assert.ok(!frame()?.className.includes('bg-state-hover'))
  assert.ok(view.container.querySelector('img')?.className.includes('opacity-100'))
  const initial = view.container.querySelector('[data-row="miro"] [data-logo]')

  assert.equal(initial?.getAttribute('data-logo'), 'initial')
  assert.ok(initial?.className.includes('bg-state-hover'), 'no logo: the same quiet square')
  assert.ok(!(initial?.getAttribute('style') ?? '').includes('hsl'), 'no colour of its own')
  await view.unmount()
})
