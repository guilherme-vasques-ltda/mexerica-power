import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const capturePage = mock.fn(async (_area: unknown) => picture)
const resize = mock.fn((_size: unknown) => picture)
const picture = {
  isEmpty: () => false,
  getSize: () => ({ width: 900, height: 2400 }),
  resize,
  toPNG: () => Buffer.from('png'),
}
const mainFrame = { url: 'app://./index.html' }
const contents = {
  mainFrame,
  getType: () => 'window',
  getZoomFactor: () => 1,
  capturePage,
}

mock.module('electron', {
  namedExports: {
    BrowserWindow: { fromWebContents: () => ({ getContentSize: () => [800, 600] }) },
  },
})
delete process.env.VITE_DEV_SERVER_URL
const { frameArea, videoFrameChannels } = await import('./video-frame.ts')
const capture = (area: unknown, senderFrame: unknown = mainFrame) =>
  videoFrameChannels['mexerica:captureVideoFrame']({ sender: contents, senderFrame } as never, area)

test('the area follows the page zoom and never takes a pixel around the picture', () => {
  const size = [800, 600]

  assert.deepEqual(frameArea({ x: 10.4, y: 20, width: 100, height: 50.9 }, 1, size), {
    x: 11,
    y: 20,
    width: 99,
    height: 50,
  })
  assert.deepEqual(frameArea({ x: 10, y: 20, width: 100, height: 50 }, 2, size), {
    x: 20,
    y: 40,
    width: 200,
    height: 100,
  })
})

test('an area that is malformed, empty or outside the window is refused', async () => {
  const area = { x: 0, y: 0, width: 800, height: 600 }

  for (const wrong of [
    null,
    'all',
    {},
    { ...area, x: -1 },
    { ...area, width: 801 },
    { ...area, y: 1 },
    { ...area, height: 0 },
    { ...area, width: Number.NaN },
    { ...area, width: '800' },
  ])
    await assert.rejects(capture(wrong), /Invalid video frame area/u)
  assert.equal(capturePage.mock.callCount(), 0)
})

test("only the app's own page may ask, for its own window", async () => {
  const area = { x: 0, y: 0, width: 100, height: 100 }

  await assert.rejects(capture(area, { url: 'app://./index.html' }))
  await assert.rejects(capture(area, null))
  assert.equal(capturePage.mock.callCount(), 0)
  assert.deepEqual(await capture(area), Buffer.from('png'))
  assert.deepEqual(capturePage.mock.calls[0].arguments, [area])
  assert.deepEqual(resize.mock.calls[0].arguments, [{ height: 1600 }])
})
