import assert from 'node:assert/strict'

import { MAX_MAP_IMAGE_LENGTH as SERVER_MAX_MAP_IMAGE_LENGTH } from '@mexerica/chat-ui'
import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'


import {
  chatPreviewSettingsPatch,
  MAX_MAP_IMAGE_LENGTH,
  parseChatPreviewSettings,
  parseStaticMapAnswer,
} from '../../../shared/mexerica/chat-previews.ts'

import type { StaticMapAnswer } from '../../../shared/mexerica/chat-previews.ts'
import type { MapBlock } from '@mexerica/chat-ui'

const { MapBlockCard } = await import('./MapBlock')

const BLOCK: MapBlock = {
  v: 1,
  type: 'map',
  props: {
    title: 'Lojas no centro',
    pins: [
      { lat: -23.5505, lng: -46.6333, label: 'Loja Centro' },
      { lat: -23.5614, lng: -46.6559, label: 'Loja Paulista' },
    ],
  },
}
const SVG = 'data:image/svg+xml;base64,PHN2Zy8+'
const SERVER_MAP = {
  image: SVG,
  width: 640,
  height: 320,
  zoom: 14,
  attribution: '© OpenStreetMap contributors',
}
const card = (answer: StaticMapAnswer | null | undefined, block: MapBlock = BLOCK) =>
  renderToStaticMarkup(createElement(MapBlockCard, { block, answer }))

test('before the server answers, the card shows the places and a placeholder, no image', () => {
  const html = card(undefined)

  assert.match(html, /Lojas no centro/)
  assert.match(html, /Loja Centro/)
  assert.match(html, /-23\.5505, -46\.6333/)
  assert.match(html, /data-testid="map-loading"/)
  assert.doesNotMatch(html, /<img/)
})

test('the map comes from the server, inline (its licence line is drawn in it)', () => {
  const html = card({ enabled: true, map: SERVER_MAP })

  assert.match(html, /<img src="data:image\/svg\+xml;base64,PHN2Zy8\+"/)
  assert.match(html, /alt="Lojas no centro"/)
  assert.doesNotMatch(html, /map-loading/)
  assert.doesNotMatch(html, /tile\.openstreetmap\.org/)
})

test('with maps off, an old server or a failure, the card keeps only the list', () => {
  for (const answer of [{ enabled: false, map: null }, { enabled: true, map: null }, null]) {
    const html = card(answer)

    assert.doesNotMatch(html, /<img/)
    assert.doesNotMatch(html, /map-loading/)
    assert.match(html, /Loja Paulista/)
  }
})

test('Open in map goes to openstreetmap.org, with a marker for one place', () => {
  assert.match(card(null), /href="https:\/\/www\.openstreetmap\.org\/#map=\d+\/-23\.\d+\/-46\.\d+"/)
  const one: MapBlock = { ...BLOCK, props: { pins: [BLOCK.props.pins[0]!], zoom: 12 } }

  assert.match(
    card(null, one),
    /href="https:\/\/www\.openstreetmap\.org\/\?mlat=-23\.5505&amp;mlon=-46\.6333#map=12\/-23\.5505\/-46\.6333"/,
  )
})

test('the app accepts the same map image size the server caps it at', () => {
  assert.equal(MAX_MAP_IMAGE_LENGTH, SERVER_MAX_MAP_IMAGE_LENGTH)
  const image = `data:image/svg+xml;base64,${'A'.repeat(MAX_MAP_IMAGE_LENGTH - 26)}`

  assert.equal(image.length, MAX_MAP_IMAGE_LENGTH)
  assert.notEqual(parseStaticMapAnswer({ enabled: true, map: { ...SERVER_MAP, image } })?.map, null)
})

test("the server's map answer is read only as an inline SVG with sane sizes", () => {
  assert.deepEqual(parseStaticMapAnswer({ enabled: true, map: SERVER_MAP }), {
    enabled: true,
    map: SERVER_MAP,
  })
  assert.deepEqual(parseStaticMapAnswer({ enabled: false, map: SERVER_MAP }), {
    enabled: false,
    map: null,
  })
  for (const map of [
    { ...SERVER_MAP, image: 'https://tile.openstreetmap.org/1/1/1.png' },
    { ...SERVER_MAP, image: 'data:image/png;base64,iVBORw0KGgo=' },
    { ...SERVER_MAP, image: 'data:image/svg+xml,<svg onload="x"/>' },
    { ...SERVER_MAP, image: `data:image/svg+xml;base64,${'A'.repeat(4_000_000)}` },
    { ...SERVER_MAP, width: 0 },
    { ...SERVER_MAP, height: 9999 },
    { ...SERVER_MAP, zoom: 25 },
    { ...SERVER_MAP, attribution: '' },
  ]) {
    assert.deepEqual(parseStaticMapAnswer({ enabled: true, map }), { enabled: true, map: null })
  }
  assert.equal(parseStaticMapAnswer({ map: SERVER_MAP }), null)
  assert.equal(parseStaticMapAnswer('nope'), null)
})

test('settings: the map switch only when the server has it; a change sends only switches', () => {
  assert.deepEqual(parseChatPreviewSettings({ linkPreviews: true }), { linkPreviews: true })
  assert.deepEqual(parseChatPreviewSettings({ linkPreviews: true, maps: false }), {
    linkPreviews: true,
    maps: false,
  })
  assert.deepEqual(parseChatPreviewSettings({ linkPreviews: true, maps: 'no' }), {
    linkPreviews: true,
  })
  assert.equal(parseChatPreviewSettings({ maps: true }), null)
  assert.deepEqual(chatPreviewSettingsPatch({ maps: false }), { maps: false })
  assert.deepEqual(chatPreviewSettingsPatch({ linkPreviews: true, maps: 1, other: true }), {
    linkPreviews: true,
  })
})
