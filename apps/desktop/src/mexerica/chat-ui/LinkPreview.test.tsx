import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { parseLinkPreviewAnswer } from '../../../shared/mexerica/chat-previews.ts'

import type { LinkPreviewAnswer } from '../../../shared/mexerica/chat-previews.ts'
import type { LinkPreviewBlock } from '@mexerica/chat-ui'

const { LinkPreviewCard } = await import('./LinkPreview')

const URL_ = 'https://www.exemplo.com/guia'
const BLOCK: LinkPreviewBlock = {
  v: 1,
  type: 'link-preview',
  props: { url: URL_, title: 'Guia do Bot', description: 'O que o Bot disse' },
}
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const card = (answer: LinkPreviewAnswer | null | undefined) =>
  renderToStaticMarkup(createElement(LinkPreviewCard, { block: BLOCK, answer }))

test('before the server answers, the card shows what the Bot wrote and the site', () => {
  const html = card(undefined)

  assert.match(html, /Guia do Bot/)
  assert.match(html, /O que o Bot disse/)
  assert.match(html, /exemplo\.com/)
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /href="https:\/\/www\.exemplo\.com\/guia"/)
})

test("the page's own title, description and image come from the server, inline", () => {
  const html = card({
    enabled: true,
    preview: {
      url: URL_,
      title: 'Guia oficial',
      description: 'Da página',
      siteName: 'Exemplo',
      image: PNG,
    },
  })

  assert.match(html, /Guia oficial/)
  assert.match(html, /Da página/)
  assert.match(html, /Exemplo/)
  assert.match(html, new RegExp(`<img[^>]*src="${PNG.replace(/[+/]/g, '\\$&')}"`))
})

test('a team with previews off sees only the link', () => {
  const html = card({ enabled: false, preview: null })

  assert.equal(html.includes('O que o Bot disse'), false)
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /<a [^>]*href="https:\/\/www\.exemplo\.com\/guia"[^>]*>Guia do Bot<\/a>/)
})

test('only a checked inline image and a preview of the same link are kept', () => {
  assert.deepEqual(
    parseLinkPreviewAnswer(
      { enabled: true, preview: { url: URL_, title: ' T ', image: 'https://exemplo.com/a.png' } },
      URL_,
    ),
    { enabled: true, preview: { url: URL_, title: 'T' } },
  )
  assert.deepEqual(
    parseLinkPreviewAnswer(
      { enabled: true, preview: { url: URL_, image: 'data:image/svg+xml;base64,PHN2Zz4=' } },
      URL_,
    ),
    { enabled: true, preview: { url: URL_ } },
  )
  assert.deepEqual(
    parseLinkPreviewAnswer({ enabled: true, preview: { url: 'https://other.example/' } }, URL_),
    {
      enabled: true,
      preview: null,
    },
  )
  assert.equal(parseLinkPreviewAnswer({ preview: null }, URL_), null)
})
