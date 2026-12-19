import { MAX_MAP_IMAGE_LENGTH } from '@mexerica/chat-ui'
import { beforeEach, describe, expect, test } from 'bun:test'


import {
  cachedTile,
  clearStaticMaps,
  fetchTile,
  MAP_FETCH,
  staticMap,
  tileMapProvider,
  tileUrl,
} from './map-provider'

import type { MapProvider, StaticMap, TileFetch } from './map-provider'
import type { HostLookup, PinnedRequestInput } from '@/lib/net/safe-outbound'

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7])
const PINS = [
  { lat: -23.5505, lng: -46.6333, label: 'Loja Centro' },
  { lat: -23.5614, lng: -46.6559, label: 'Loja Paulista' },
]

function fakeTiles(answer: (url: string) => Uint8Array | null = () => PNG) {
  const asked: string[] = []
  const fetch: TileFetch = (url) => {
    asked.push(url)

    return Promise.resolve(answer(url))
  }

  return { asked, fetch }
}

const svgOf = (map: StaticMap) =>
  Buffer.from(map.image.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8')

beforeEach(() => clearStaticMaps())

describe('tile map provider', () => {
  test('draws the tiles that cover the frame, the numbered pins and the licence line', async () => {
    const { asked, fetch } = fakeTiles()
    const map = await tileMapProvider(OSM, fetch).renderStaticMap(PINS)

    expect(map).not.toBeNull()
    expect(map!.image.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect([map!.width, map!.height, map!.attribution]).toEqual([
      640,
      320,
      '© OpenStreetMap contributors',
    ])
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.length).toBeLessThanOrEqual(MAP_FETCH.maxTiles)
    for (const url of asked) {
      expect(url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/)
      expect(url.startsWith(`https://tile.openstreetmap.org/${map!.zoom}/`)).toBe(true)
    }
    const svg = svgOf(map!)

    expect(svg.split('<image ').length - 1).toBe(asked.length)
    expect(svg).toContain(`href="data:image/png;base64,${Buffer.from(PNG).toString('base64')}"`)
    expect(svg).toContain('>1</text>')
    expect(svg).toContain('>2</text>')
    expect(svg).toContain('© OpenStreetMap contributors')
    expect(svg).not.toContain('Loja')
    expect(svg).not.toContain('<script')
    expect(svg).not.toContain('https://tile.openstreetmap.org')
  })

  test('twelve tiles at the size limit still fit the image cap; a bigger image is not sent', async () => {
    const tile = (size: number) => {
      const bytes = new Uint8Array(size)

      bytes.set(PNG)
      for (let i = PNG.length; i < size; i += 1) bytes[i] = (i * 31) % 251

      return bytes
    }
    const pin = [{ lat: -23.5, lng: -46.615, label: 'Loja' }]
    const full = fakeTiles(() => tile(MAP_FETCH.maxTileBytes))
    const map = await tileMapProvider(OSM, full.fetch).renderStaticMap(pin, 13)

    expect(full.asked).toHaveLength(MAP_FETCH.maxTiles)
    expect(map).not.toBeNull()
    expect(map!.image.length).toBeLessThanOrEqual(MAX_MAP_IMAGE_LENGTH)

    const over = fakeTiles(() => tile(MAP_FETCH.maxTileBytes + 32 * 1024))

    expect(await tileMapProvider(OSM, over.fetch).renderStaticMap(pin, 13)).toBeNull()
    expect(over.asked).toHaveLength(MAP_FETCH.maxTiles)
  })

  test("keeps the Bot's zoom", async () => {
    const { asked, fetch } = fakeTiles()
    const map = await tileMapProvider(OSM, fetch).renderStaticMap(PINS.slice(0, 1), 12)

    expect(map!.zoom).toBe(12)
    expect(asked.every((url) => url.startsWith('https://tile.openstreetmap.org/12/'))).toBe(true)
  })

  test('wraps tile columns around the date line and skips rows off the world', async () => {
    const { asked, fetch } = fakeTiles()
    const map = await tileMapProvider(OSM, fetch).renderStaticMap(
      [{ lat: 85, lng: 179.99, label: 'Borda' }],
      1,
    )

    expect(map).not.toBeNull()
    for (const url of asked) {
      const [z, x, y] = url
        .split('/')
        .slice(-3)
        .map((part) => parseInt(part, 10))

      expect(z).toBe(1)
      expect(x! >= 0 && x! < 2).toBe(true)
      expect(y! >= 0 && y! < 2).toBe(true)
    }
  })

  test('no map when any tile is missing', async () => {
    let n = 0
    const { fetch } = fakeTiles(() => (++n === 2 ? null : PNG))

    expect(await tileMapProvider(OSM, fetch).renderStaticMap(PINS)).toBeNull()
  })

  test('a tile template that is not https with z, x and y draws nothing and asks nothing', async () => {
    for (const template of [
      'http://tiles.example.com/{z}/{x}/{y}.png',
      'https://tiles.example.com/{z}/{x}.png',
      'not a url {z}{x}{y}',
    ]) {
      const { asked, fetch } = fakeTiles()

      expect(await tileMapProvider(template, fetch).renderStaticMap(PINS)).toBeNull()
      expect(asked).toEqual([])
    }
    expect(tileUrl('https://tiles.example.com/{z}/{x}/{y}.png?k=1', 3, 4, 5)).toBe(
      'https://tiles.example.com/3/4/5.png?k=1',
    )
  })
})

describe('reading a tile', () => {
  function server(answer: (input: PinnedRequestInput) => Response, address = '93.184.216.34') {
    const calls: PinnedRequestInput[] = []
    const lookup: HostLookup = () => Promise.resolve([{ address, family: 4 }])
    const request = (input: PinnedRequestInput) => {
      calls.push(input)

      return Promise.resolve(answer(input))
    }

    return { calls, read: fetchTile({ lookup, request }) }
  }
  const png = (body: Uint8Array = PNG, headers: Record<string, string> = {}) =>
    new Response(body, { headers: { 'content-type': 'image/png', ...headers } })

  test('reads a PNG with the named User-Agent and never sends no-cache', async () => {
    const { calls, read } = server(() => png())

    expect(await read('https://tile.openstreetmap.org/3/4/5.png')).toEqual(PNG)
    expect(calls[0]!.headers.get('user-agent')).toBe(MAP_FETCH.userAgent)
    expect(calls[0]!.headers.get('cache-control')).toBeNull()
    expect(calls[0]!.headers.get('pragma')).toBeNull()
    expect(calls[0]!.headers.get('referer')).toBeNull()
  })

  test('refuses a private tile host before any request', async () => {
    for (const url of ['https://127.0.0.1/1/1/1.png', 'https://localhost/1/1/1.png']) {
      const { calls, read } = server(() => png())

      expect(await read(url)).toBeNull()
      expect(calls).toEqual([])
    }
    const resolvesPrivate = server(() => png(), '10.0.0.8')

    expect(await resolvesPrivate.read('https://tiles.example.com/1/1/1.png')).toBeNull()
    expect(resolvesPrivate.calls).toEqual([])
  })

  test('refuses what is not a PNG, an error and a tile over the limit', async () => {
    const big = new Uint8Array(MAP_FETCH.maxTileBytes + 10)

    big.set(PNG)
    for (const response of [
      () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
      () => png(Uint8Array.from([1, 2, 3, 4])),
      () => new Response(PNG, { status: 500, headers: { 'content-type': 'image/png' } }),
      () => png(big),
    ]) {
      expect(await server(response).read('https://tile.openstreetmap.org/1/1/1.png')).toBeNull()
    }
  })
})

describe('staticMap cache', () => {
  function counting(result: StaticMap | null) {
    let calls = 0
    const provider: MapProvider = {
      renderStaticMap: () => {
        calls += 1

        return Promise.resolve(result)
      },
    }

    return { provider, calls: () => calls }
  }
  const MAP: StaticMap = {
    image: 'data:image/svg+xml;base64,PHN2Zy8+',
    width: 640,
    height: 320,
    zoom: 14,
    attribution: '© OpenStreetMap contributors',
  }

  test('draws a map once for the same places, whatever their labels', async () => {
    const { provider, calls } = counting(MAP)

    expect(await staticMap(PINS, undefined, provider)).toEqual(MAP)
    expect(
      await staticMap(
        PINS.map((pin) => ({ ...pin, label: 'Outro nome' })),
        undefined,
        provider,
      ),
    ).toEqual(MAP)
    expect(calls()).toBe(1)
    await staticMap(PINS, 10, provider)
    expect(calls()).toBe(2)
  })

  test('one render at a time for the same map', async () => {
    const { provider, calls } = counting(MAP)

    await Promise.all([staticMap(PINS, 9, provider), staticMap(PINS, 9, provider)])
    expect(calls()).toBe(1)
  })

  test('a failure is kept for a while instead of asking the tile server again', async () => {
    const { provider, calls } = counting(null)

    expect(await staticMap(PINS, undefined, provider)).toBeNull()
    expect(await staticMap(PINS, undefined, provider)).toBeNull()
    expect(calls()).toBe(1)
  })

  test('each tile is read once and kept; a missing one is asked again', async () => {
    let missing = true
    const { asked, fetch } = fakeTiles((url) => (url.endsWith('/2.png') && missing ? null : PNG))
    const read = cachedTile(fetch)

    expect(await read('https://tile.openstreetmap.org/1/1/1.png')).toEqual(PNG)
    expect(await read('https://tile.openstreetmap.org/1/1/1.png')).toEqual(PNG)
    expect(await read('https://tile.openstreetmap.org/1/1/2.png')).toBeNull()
    missing = false
    expect(await read('https://tile.openstreetmap.org/1/1/2.png')).toEqual(PNG)
    expect(asked).toEqual([
      'https://tile.openstreetmap.org/1/1/1.png',
      'https://tile.openstreetmap.org/1/1/2.png',
      'https://tile.openstreetmap.org/1/1/2.png',
    ])
  })
})
