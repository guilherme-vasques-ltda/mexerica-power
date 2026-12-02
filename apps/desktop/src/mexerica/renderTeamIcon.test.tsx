import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'

import { TEAM_ICON_STROKE } from './teamIcons'

// The PNG path draws on a canvas, which happy-dom does not paint: the image
// decode, the 2D context and `toBlob` are stood in for, and the test checks what
// renderTeamIcon does with them.
const dom = new Window()

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  writable: true,
  value: dom.document,
})

const { renderTeamIcon, TEAM_ICON_SIZE } = await import('./renderTeamIcon')

type Drawn = { src: string; size: number[] }

class FakeImage {
  src = ''
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  decode() {
    return Promise.resolve()
  }
}

function stubCanvas({
  context = true,
  blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' }),
}: {
  context?: boolean
  blob?: Blob | null
}) {
  const drawn: Drawn[] = []
  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind: string) =>
      context && kind === '2d'
        ? {
            drawImage: (image: FakeImage, _x: number, _y: number, w: number, h: number) =>
              drawn.push({ src: image.src, size: [w, h] }),
          }
        : null,
    toBlob: (done: (value: Blob | null) => void, type: string) => {
      assert.equal(type, 'image/png')
      done(blob)
    },
  }
  const create = dom.document.createElement.bind(dom.document)

  Object.defineProperty(globalThis, 'Image', {
    configurable: true,
    writable: true,
    value: FakeImage,
  })
  dom.document.createElement = ((name: string) =>
    name === 'canvas' ? canvas : create(name)) as typeof dom.document.createElement

  return { canvas, drawn }
}

afterEach(() => {
  Reflect.deleteProperty(dom.document, 'createElement')
  Reflect.deleteProperty(globalThis, 'Image')
})

test('renderTeamIcon draws the icon SVG onto a 128px canvas and returns the PNG bytes', async () => {
  const { canvas, drawn } = stubCanvas({})
  const bytes = await renderTeamIcon('office')

  assert.deepEqual([...bytes], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  assert.equal(canvas.width, TEAM_ICON_SIZE)
  assert.equal(canvas.height, TEAM_ICON_SIZE)
  assert.equal(drawn.length, 1)
  assert.deepEqual(drawn[0].size, [TEAM_ICON_SIZE, TEAM_ICON_SIZE])
  assert.ok(drawn[0].src.startsWith('data:image/svg+xml;charset=utf-8,'))
  const svg = decodeURIComponent(drawn[0].src.slice(drawn[0].src.indexOf(',') + 1))

  assert.match(svg, /^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.ok(svg.includes(`stroke="${TEAM_ICON_STROKE}"`))
})

test('renderTeamIcon throws when there is no 2D canvas to draw on', async () => {
  stubCanvas({ context: false })
  await assert.rejects(renderTeamIcon('person'), /No 2D canvas/)
})

test('renderTeamIcon throws when the canvas cannot encode a PNG', async () => {
  stubCanvas({ blob: null })
  await assert.rejects(renderTeamIcon('person'), /could not be encoded as PNG/)
})
