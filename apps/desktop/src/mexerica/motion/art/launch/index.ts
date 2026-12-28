import { brand, opening } from './brand'
import { chat, view } from './chat'
import { extras } from './extras'
import { revealMap, unfold } from './fold'
import { frame, leaf, lerp, smooth } from './paint'
import { town } from './town'

import type { Production } from '../../production'
import type { Frame } from './paint'

function context(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')

  if (!g) throw new Error('Missing launch canvas')

  return g
}

// Paper texture is seeded so seeking to a frame yields the same pixels as playback.
function texture() {
  const tile = document.createElement('canvas')

  tile.width = 240
  tile.height = 240
  const gc = context(tile),
    pix = gc.createImageData(240, 240)
  let state = 97

  for (let i = 0; i < pix.data.length; i += 4) {
    state = (state * 16807) % 2147483647
    const v = state % 256

    pix.data.set([v, v, v, Math.abs(v - 127) * 0.135], i)
  }
  gc.putImageData(pix, 0, 0)
  const grain = gc.createPattern(tile, 'repeat')

  if (!grain) throw new Error('Missing launch texture')

  return grain
}

function land(f: Frame, t: number) {
  const s = smooth(t, 14.58, 0.42)

  if (!s) return
  const { L, layer, bg } = f
  const { x, y, scale, dy, p } = view(f, t, true)
  const width = (L ? 349 : 408) * 1.055
  const fromX = L ? 637 : 270,
    fromY = L ? 269 : 530

  // Bring the same sheet back to its exact position inside the attachment.
  layer([0, 0, 0, 1], () => chat(f, t, true), s)
  layer([0, 0, 0, 1], () => bg(leaf), 4 * s * (1 - s))
  unfold(
    f,
    [lerp(fromX, x - scale, s), lerp(fromY, y + (400 - dy - p / 2) * scale, s)],
    lerp(width, 300 * scale, s),
    -0.046 * (1 - s),
    1,
  )
}

function compose(f: Frame, t: number) {
  if (t < 2.55) opening(f, t)
  else if (t < 5) brand(f, t)
  else if (t < 11.5) chat(f, t)
  else if (t < 15) {
    revealMap(f, t)
    land(f, t)
  } else if (t < 17.5) chat(f, t, true)
  else if (t < 20.5) extras(f, t)
  else brand(f, t, true)
}

export function createLaunch(images: ReadonlyMap<string, HTMLImageElement>) {
  const grain = texture()
  const paper = document.createElement('canvas')

  paper.width = 1224
  paper.height = 1584
  const map = context(paper)
  let printed: { time: number; name: string; location: string } | undefined

  function printMap(edit: Production, t: number) {
    const { nome, local } = edit.evento ?? {}
    const time = t >= 11.5 && t < 15 ? t - 11.5 : 4

    if (printed?.time === time && printed.name === nome && printed.location === local) return
    map.direction = 'ltr'
    map.setTransform(2.4, 0, 0, 2.4, 0, 0)
    const sheet = frame(map, images, edit, paper)

    town(sheet, time)
    printed = { time, name: sheet.event.nome, location: sheet.event.local }
  }

  return (canvas: HTMLCanvasElement, time: number, edit: Production) => {
    const g = context(canvas)
    const f = frame(g, images, edit, paper)

    if (time >= 5 && time < 17.5) printMap(edit, time)
    g.save()
    try {
      g.setTransform(canvas.width / f.W, 0, 0, canvas.height / f.H, 0, 0)
      g.imageSmoothingQuality = 'high'
      g.direction = 'ltr'
      compose(f, time)
      g.resetTransform()
      g.globalCompositeOperation = 'overlay'
      g.fillStyle = grain
      g.fillRect(0, 0, canvas.width, canvas.height)
    } finally {
      g.restore()
    }
  }
}
