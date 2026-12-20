import { z } from 'zod'

import { MAX_MAP_PIN_LABEL_LENGTH, MAX_MAP_PINS, MAX_TITLE_LENGTH } from '../limits.mjs'

/**
 * Places on a map (MEP-1101). The image is drawn by this app's server from OpenStreetMap tiles;
 * the person's device only opens openstreetmap.org when they click.
 */
export const MAP_SIZE = Object.freeze({ width: 640, height: 320, padding: 32 })
export const MAP_MIN_ZOOM = 1
export const MAP_MAX_ZOOM = 18
const MAX_FIT_ZOOM = 16
const SINGLE_PIN_ZOOM = 15
const MAX_LATITUDE = 85.05112878
const TILE_SIZE = 256

export const mapPinSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    label: z.string().trim().min(1).max(MAX_MAP_PIN_LABEL_LENGTH),
  })
  .strict()

export const mapPropsSchema = z
  .object({
    pins: z.array(mapPinSchema).min(1).max(MAX_MAP_PINS),
    zoom: z.number().int().min(MAP_MIN_ZOOM).max(MAP_MAX_ZOOM).optional(),
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
  })
  .strict()

export const MAP_LIMITS = Object.freeze({
  minPins: 1,
  maxPins: MAX_MAP_PINS,
  maxPinLabelLength: MAX_MAP_PIN_LABEL_LENGTH,
  maxTitleLength: MAX_TITLE_LENGTH,
  minZoom: MAP_MIN_ZOOM,
  maxZoom: MAP_MAX_ZOOM,
})

/** Web Mercator pixel position of a point at `zoom`, in a world `256 * 2^zoom` pixels wide. */
export function projectToWorld(lat, lng, zoom) {
  const scale = TILE_SIZE * 2 ** zoom
  const phi = (Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat)) * Math.PI) / 180

  return {
    x: ((lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * scale,
  }
}

function unprojectY(y, zoom) {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * 2 ** zoom)

  return (180 / Math.PI) * Math.atan(Math.sinh(n))
}

/** The centre and zoom that show every pin in the map's frame: the Bot's zoom, or the closest fit. */
export function fitMapView(pins, zoom) {
  const fits = (z) => {
    const points = pins.map((pin) => projectToWorld(pin.lat, pin.lng, z))
    const xs = points.map((p) => p.x)
    const ys = points.map((p) => p.y)

    return {
      ok:
        Math.max(...xs) - Math.min(...xs) <= MAP_SIZE.width - 2 * MAP_SIZE.padding &&
        Math.max(...ys) - Math.min(...ys) <= MAP_SIZE.height - 2 * MAP_SIZE.padding,
      x: (Math.max(...xs) + Math.min(...xs)) / 2,
      y: (Math.max(...ys) + Math.min(...ys)) / 2,
    }
  }
  let chosen = zoom ?? (pins.length === 1 ? SINGLE_PIN_ZOOM : MAP_MIN_ZOOM)

  if (zoom === undefined && pins.length > 1) {
    for (let z = MAX_FIT_ZOOM; z >= MAP_MIN_ZOOM; z -= 1) {
      if (fits(z).ok) {
        chosen = z
        break
      }
    }
  }
  const centre = fits(chosen)

  return {
    zoom: chosen,
    lat: unprojectY(centre.y, chosen),
    lng: (centre.x / (TILE_SIZE * 2 ** chosen)) * 360 - 180,
  }
}

const coord = (value) => Number(value.toFixed(5))

/** openstreetmap.org at a view, with a marker when one place is meant. */
export function openStreetMapUrl(view, marker = false) {
  const lat = coord(view.lat)
  const lng = coord(view.lng)
  const query = marker ? `?mlat=${lat}&mlon=${lng}` : ''

  return `https://www.openstreetmap.org/${query}#map=${view.zoom}/${lat}/${lng}`
}

const escapeText = (text) => text.replace(/[\\`*_[\]<>#|]/g, (char) => `\\${char}`)

export function mapToMarkdown(block) {
  const { pins, title, zoom } = block.props
  const lines = pins.map((pin) => {
    const url = openStreetMapUrl(
      { lat: pin.lat, lng: pin.lng, zoom: zoom ?? SINGLE_PIN_ZOOM },
      true,
    )

    return `- 📍 ${escapeText(pin.label)} — ${coord(pin.lat)}, ${coord(pin.lng)} ([OpenStreetMap](<${url}>))`
  })

  return title ? `**${escapeText(title)}**\n\n${lines.join('\n')}` : lines.join('\n')
}

export const mapBlockSpec = Object.freeze({
  type: 'map',
  version: 1,
  schema: mapPropsSchema,
  toMarkdown: mapToMarkdown,
  limits: MAP_LIMITS,
})
