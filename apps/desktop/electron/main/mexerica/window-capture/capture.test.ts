import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as Capture from './capture.ts'

let capture: typeof Capture
let displaySize = { width: 1920, height: 1080, scale: 1 }

before(async () => {
  mock.module('electron', {
    namedExports: {
      BrowserWindow: { getAllWindows: () => [] },
      desktopCapturer: { getSources: async () => [] },
      screen: {
        getAllDisplays: () => [
          {
            size: { width: displaySize.width, height: displaySize.height },
            scaleFactor: displaySize.scale,
          },
        ],
      },
    },
  })
  capture = await import('./capture.ts')
})

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])

function source(id: string, name: string, bytes: Buffer | null = png) {
  return {
    id,
    name,
    thumbnail: {
      isEmpty: () => bytes === null || bytes.length === 0,
      toPNG: () => bytes ?? Buffer.alloc(0),
    },
  }
}

test('captureSource fetches the chosen window at native resolution capped at 8192', async () => {
  const sizes: { width: number; height: number }[] = []
  const list = async (options: { thumbnailSize?: { width: number; height: number } }) => {
    sizes.push(options.thumbnailSize!)

    return [source('window:1:0', 'Notes')]
  }

  displaySize = { width: 5120, height: 2880, scale: 2 }
  const result = await capture.captureSource('window:1:0', {
    getSources: list as never,
  })

  assert.equal(result.ok, true)
  if (result.ok) assert.deepEqual(Buffer.from(result.bytes), png)
  assert.deepEqual(sizes[1], { width: 8192, height: 4608 })
  displaySize = { width: 1920, height: 1080, scale: 1 }
})

test('captureSource refuses stale, own, protected and empty windows', async () => {
  const env = (ids: string[], own: string[] = [], bytes: Buffer | null = png) => ({
    getSources: (async () =>
      ids.map((id) =>
        source(id, id === 'window:9:0' ? 'PayPal' : id === 'window:8:0' ? 'Notes' : id, bytes),
      )) as never,
    ownSourceIds: () => own,
    largestDisplay: () => ({ width: 100, height: 100 }),
  })

  assert.deepEqual(await capture.captureSource('missing', env(['window:1:0'])), {
    ok: false,
    reason: 'stale',
  })
  assert.deepEqual(await capture.captureSource('window:1:0', env(['window:1:0'], ['window:1:0'])), {
    ok: false,
    reason: 'stale',
  })
  assert.deepEqual(await capture.captureSource('window:9:0', env(['window:9:0'])), {
    ok: false,
    reason: 'stale',
  })
  assert.deepEqual(await capture.captureSource('window:8:0', env(['window:8:0'], [], null)), {
    ok: false,
    reason: 'empty',
  })
})
