import { fitMapView, MAP_SIZE, MAX_MAP_IMAGE_LENGTH, projectToWorld } from '@mexerica/chat-ui'

import { config } from '@/config'

import { ttlCache } from '../skills-discover/cache'

import { guardedGet, IMAGE_SIGNATURES, mediaType, readUpTo } from './link-unfurl'

import type { LinkFetchDeps } from './link-unfurl'
import type { MapPin } from '@mexerica/chat-ui'

/**
 * The static map of MEP-1101: this server reads the map tiles and draws the pins itself, so the
 * person's device never contacts the map's server when a message opens. Tiles come from
 * OpenStreetMap (or MEXERICA_MAP_TILE_URL) through safe-outbound, https only and public hosts
 * only, with a named User-Agent, kept seven days as its tile policy asks. The answer is one SVG
 * image (tiles inline as checked PNG, pins as numbers that match the card's list, the licence
 * line), which the app shows as an `<img>`: no script runs and nothing else is loaded.
 */
export type StaticMap = {
  /** `data:image/svg+xml;base64,...` */
  image: string
  width: number
  height: number
  zoom: number
  attribution: string
}

export type MapProvider = {
  renderStaticMap: (pins: readonly MapPin[], zoom?: number) => Promise<StaticMap | null>
}

export const MAP_FETCH = Object.freeze({
  timeoutMs: 5_000,
  /** 12 tiles this size, base64 inside the SVG and the SVG base64 again, stay under
   * MAX_MAP_IMAGE_LENGTH; a bigger image is not sent (the app keeps the list). */
  maxTileBytes: 160 * 1024,
  maxTiles: 12,
  parallel: 2,
  userAgent: 'MexericaMaps/1 (+https://mexerica.app)',
  attribution: '© OpenStreetMap contributors',
})

const TILE = 256

export type TileFetch = (url: string) => Promise<Uint8Array | null>

/** The tile URL for z/x/y, or null when the template is not an https URL with all three. */
export function tileUrl(template: string, z: number, x: number, y: number): string | null {
  if (!['{z}', '{x}', '{y}'].every((part) => template.includes(part))) return null
  const url = template.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)

  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** One PNG tile, checked by type and first bytes, or null. */
export function fetchTile(deps: LinkFetchDeps = {}): TileFetch {
  return async (url) => {
    try {
      const signal = AbortSignal.timeout(MAP_FETCH.timeoutMs)
      const response = await guardedGet(url, 'image/png', deps, signal, MAP_FETCH.userAgent)
      const declared = Number(response.headers.get('content-length') ?? '0')

      if (
        !response.ok ||
        mediaType(response) !== 'image/png' ||
        declared > MAP_FETCH.maxTileBytes
      ) {
        await response.body?.cancel()

        return null
      }
      const { bytes, whole } = await readUpTo(response, MAP_FETCH.maxTileBytes + 1)

      return whole &&
        bytes.byteLength <= MAP_FETCH.maxTileBytes &&
        IMAGE_SIGNATURES['image/png']!(bytes)
        ? bytes
        : null
    } catch {
      return null
    }
  }
}

const tiles = ttlCache<Uint8Array>(7 * 24 * 60 * 60 * 1000, 1000)

/** `fetch`, with each tile kept seven days (OpenStreetMap's tile policy). */
export function cachedTile(fetch: TileFetch): TileFetch {
  return async (url) => {
    const cached = tiles.get(url)

    if (cached) return cached
    const bytes = await fetch(url)

    if (bytes) tiles.set(url, bytes)

    return bytes
  }
}

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>) {
  const results: R[] = []

  for (let i = 0; i < items.length; i += size) {
    results.push(...(await Promise.all(items.slice(i, i + size).map(run))))
  }

  return results
}

const PIN_PATH = 'M0 0C-2-6-11-10-11-19a11 11 0 1 1 22 0c0 9-9 13-11 19z'

function pinSvg(x: number, y: number, n: number) {
  return (
    `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">` +
    `<path d="${PIN_PATH}" fill="#B4530A" stroke="#FFF8EE" stroke-width="2"/>` +
    `<text y="-15" font-size="${n > 9 ? 9 : 11}" font-weight="700" fill="#FFF8EE" text-anchor="middle">${n}</text></g>`
  )
}

/** A map that draws OpenStreetMap-style raster tiles from `template`, read with `fetch`. */
export function tileMapProvider(
  template: string = config.mexericaChatMaps.tileUrl,
  fetch: TileFetch = cachedTile(fetchTile()),
): MapProvider {
  return {
    renderStaticMap: async (pins, zoom) => {
      const { width, height } = MAP_SIZE
      const view = fitMapView(pins, zoom)
      const centre = projectToWorld(view.lat, view.lng, view.zoom)
      const left = centre.x - width / 2
      const top = centre.y - height / 2
      const count = 2 ** view.zoom
      const wanted: { url: string; x: number; y: number }[] = []

      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height - 1) / TILE); ty += 1) {
        if (ty < 0 || ty >= count) continue
        for (
          let tx = Math.floor(left / TILE);
          tx <= Math.floor((left + width - 1) / TILE);
          tx += 1
        ) {
          const url = tileUrl(template, view.zoom, ((tx % count) + count) % count, ty)

          if (!url) return null
          wanted.push({ url, x: tx * TILE - left, y: ty * TILE - top })
        }
      }
      if (wanted.length === 0 || wanted.length > MAP_FETCH.maxTiles) return null
      const images = await inBatches(wanted, MAP_FETCH.parallel, (tile) => fetch(tile.url))

      if (images.some((bytes) => !bytes)) return null
      const placed = pins
        .map((pin, i) => ({ ...projectToWorld(pin.lat, pin.lng, view.zoom), n: i + 1 }))
        .sort((a, b) => a.y - b.y)
      const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui,sans-serif">`,
        `<rect width="${width}" height="${height}" fill="#E6E3DD"/>`,
        ...wanted.map(
          (tile, i) =>
            `<image x="${tile.x.toFixed(1)}" y="${tile.y.toFixed(1)}" width="${TILE}" height="${TILE}" href="data:image/png;base64,${Buffer.from(images[i]!).toString('base64')}"/>`,
        ),
        ...placed.map((pin) => pinSvg(pin.x - left, pin.y - top, pin.n)),
        `<rect x="${width - 160}" y="${height - 16}" width="160" height="16" fill="#FFFFFF" fill-opacity="0.8"/>`,
        `<text x="${width - 4}" y="${height - 4}" font-size="10" fill="#333333" text-anchor="end">${MAP_FETCH.attribution}</text>`,
        '</svg>',
      ].join('')

      const image = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

      if (image.length > MAX_MAP_IMAGE_LENGTH) return null

      return {
        image,
        width,
        height,
        zoom: view.zoom,
        attribution: MAP_FETCH.attribution,
      }
    },
  }
}

const maps = ttlCache<StaticMap>(24 * 60 * 60 * 1000, 200)
const failures = ttlCache<true>(10 * 60 * 1000, 200)
const pending = new Map<string, Promise<StaticMap | null>>()
const MAX_PENDING = 10

/** The pins' positions and zoom: the labels are not drawn, so they do not change the image. */
const mapKey = (pins: readonly MapPin[], zoom?: number) =>
  JSON.stringify([zoom ?? null, pins.map((pin) => [pin.lat, pin.lng])])

/** The map for `pins`, kept a day (a failure ten minutes), one render at a time per map and at
 * most ten at once. */
export async function staticMap(
  pins: readonly MapPin[],
  zoom?: number,
  provider: MapProvider = tileMapProvider(),
): Promise<StaticMap | null> {
  const key = mapKey(pins, zoom)
  const cached = maps.get(key)

  if (cached) return cached
  if (failures.get(key)) return null
  const running = pending.get(key)

  if (running) return await running
  if (pending.size >= MAX_PENDING) return null
  const rendering = provider
    .renderStaticMap(pins, zoom)
    .catch(() => null)
    .then((map) => {
      if (map) maps.set(key, map)
      else failures.set(key, true)

      return map
    })
    .finally(() => pending.delete(key))

  pending.set(key, rendering)

  return await rendering
}

/** For tests. */
export function clearStaticMaps() {
  maps.clear()
  failures.clear()
  tiles.clear()
}
