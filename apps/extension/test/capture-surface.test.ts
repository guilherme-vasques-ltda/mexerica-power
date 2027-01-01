import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'

import { captureSurface, type CaptureSource } from '../src/background/capture-surface'
import { captureTabScreenshot } from '../src/background/cdp-driver'
import { attachDebugger, detachDebugger } from '../src/background/debugger-hub'

type Source = CaptureSource
type Listener = (source: Source, method: string, params?: object) => void
const listeners = new Set<Listener>()
const commands: [number | undefined, string][] = []
const deleted: (number | undefined)[] = []
const never = new Promise(() => {})
const chromeGlobal = globalThis as typeof globalThis & { chrome?: unknown }
const originalChrome = chromeGlobal.chrome
const tab = 10
const frame = { id: 'main', loaderId: 'document', url: 'https://example.test/' }
let respond: (method: string) => unknown
let attach: () => Promise<void>
let active = false
let url = frame.url

const emit = (source: Source, method: string, params: object) => {
  for (const listener of [...listeners]) listener(source, method, params)
}
const sendFrame = (source: Source, data: string, timestamp = Date.now() / 1000) =>
  emit(source, 'Page.screencastFrame', { data, metadata: { timestamp } })
const deadline = () => new AbortController()
const allowed = (signal: AbortSignal) => ({ signal, mayUse: async () => true })
const setUp = async () => {
  await detachDebugger(tab)
  await attachDebugger(tab)
  commands.length = 0
  deleted.length = 0
}

beforeAll(() => {
  chromeGlobal.chrome = {
    debugger: {
      onEvent: {
        addListener: (listener: Listener) => listeners.add(listener),
        removeListener: (listener: Listener) => listeners.delete(listener),
      },
      onDetach: { addListener: () => {} },
      attach: async () => attach(),
      detach: async ({ tabId }: Source) => {
        deleted.push(tabId)
      },
      sendCommand: async ({ tabId }: Source, method: string) => {
        commands.push([tabId, method])

        return respond(method)
      },
    },
    tabs: { get: async () => ({ active, url }) },
  }
})

beforeEach(async () => {
  attach = async () => {}
  active = false
  url = frame.url
  respond = (method) => (method === 'Page.getFrameTree' ? { frameTree: { frame } } : undefined)
  await setUp()
})

afterAll(() => {
  chromeGlobal.chrome = originalChrome
})

test('accepts one frame from the designated root, then ends its stream', async () => {
  const limit = deadline()
  const capture = captureSurface(tab, 72, limit.signal, limit.signal)

  sendFrame({ tabId: tab + 1 }, 'other tab')
  sendFrame({ tabId: tab, sessionId: 'child' }, 'other frame')
  sendFrame({ tabId: tab }, 'previous capture', Date.now() / 1000 - 1)
  sendFrame({ tabId: tab }, 'right frame')
  sendFrame({ tabId: tab }, 'extra frame')
  expect(await capture).toBe('right frame')
  expect(commands).toEqual([
    [tab, 'Page.startScreencast'],
    [tab, 'Page.stopScreencast'],
  ])
})

test('a stopped request closes the stream and discards a late frame', async () => {
  const request = new AbortController()
  const limit = deadline()
  const capture = captureSurface(tab, 72, request.signal, limit.signal)

  request.abort(new Error('stopped'))
  sendFrame({ tabId: tab }, 'late')
  await expect(capture).rejects.toThrow('stopped')
  expect(commands).toEqual([
    [tab, 'Page.startScreencast'],
    [tab, 'Page.stopScreencast'],
  ])
  expect(deleted).toEqual([])
})

test('a silent native command cannot hold the queue beyond the deadline', async () => {
  respond = () => never
  const limit = deadline()
  const capture = captureSurface(tab, 72, limit.signal, limit.signal)

  limit.abort(new Error('deadline'))
  await expect(capture).rejects.toThrow('deadline')
  expect(commands).toEqual([
    [tab, 'Page.startScreencast'],
    [tab, 'Page.stopScreencast'],
  ])
  expect(deleted).toEqual([tab])
})

test('does not return pixels if the top document changed while the frame was in flight', async () => {
  let read = 0

  respond = (method) => {
    if (method === 'Page.getFrameTree') {
      return { frameTree: { frame: { ...frame, loaderId: String(++read) } } }
    }
    if (method === 'Page.startScreencast') sendFrame({ tabId: tab }, 'old document')
  }
  const limit = deadline()

  await expect(captureTabScreenshot(tab, allowed(limit.signal), limit.signal)).rejects.toThrow(
    'This page could not be read.',
  )
  expect(commands.map(([, method]) => method)).toContain('Page.stopScreencast')
})

test('rejects a screenshot at delivery if a same-document navigation changed its URL', async () => {
  url = `${frame.url}#original`
  let urlFragment = '#original'

  respond = (method) => {
    if (method === 'Page.getFrameTree') return { frameTree: { frame: { ...frame, urlFragment } } }
    if (method === 'Page.startScreencast') sendFrame({ tabId: tab }, 'original document')
  }
  const limit = deadline()
  const capture = await captureTabScreenshot(tab, allowed(limit.signal), limit.signal)

  expect(capture.url).toBe(url)
  urlFragment = '#changed'
  url = `${frame.url}${urlFragment}`
  expect(await capture.confirm()).toBe(false)
})

test('a large frame is recompressed once, but never returned outside the size limit', async () => {
  let count = 0
  const oversized = 'x'.repeat(2_600_001)
  respond = (method) => {
    if (method === 'Page.getFrameTree') return { frameTree: { frame } }
    if (method === 'Page.startScreencast')
      sendFrame({ tabId: tab }, ++count === 1 ? oversized : 'small')
  }
  const limit = deadline()

  expect((await captureTabScreenshot(tab, allowed(limit.signal), limit.signal)).data).toBe('small')
  expect(commands.filter(([, method]) => method === 'Page.stopScreencast')).toHaveLength(2)

  respond = (method) => {
    if (method === 'Page.getFrameTree') return { frameTree: { frame } }
    if (method === 'Page.startScreencast') sendFrame({ tabId: tab }, oversized)
  }
  await expect(captureTabScreenshot(tab, allowed(limit.signal), limit.signal)).rejects.toThrow(
    'This page could not be read.',
  )
  expect(commands.filter(([, method]) => method === 'Page.stopScreencast')).toHaveLength(4)
})

for (const reason of ['stopped', 'access revoked'] as const) {
  test(`an attach arriving after ${reason} is released before any CDP command`, async () => {
    await detachDebugger(tab)
    deleted.length = 0
    const acquired = Promise.withResolvers<void>()
    const requested = Promise.withResolvers<void>()
    attach = () => {
      requested.resolve()

      return acquired.promise
    }
    const limit = deadline()
    const request = new AbortController()
    let permitted = true
    const capturing = captureTabScreenshot(
      tab,
      { signal: request.signal, mayUse: async () => permitted },
      limit.signal,
    )
    const rejected = capturing.catch((error: unknown) => error)

    await requested.promise
    permitted = false
    if (reason === 'stopped') {
      request.abort(new Error('stopped'))
      expect(await rejected).toBeInstanceOf(Error)
    }
    acquired.resolve()
    expect(await rejected).toBeInstanceOf(Error)
    await Bun.sleep(5)
    expect(deleted).toEqual([tab])
    expect(commands).toEqual([])
  })
}

test('an unanswered capture on the active tab releases only its own debugger at the deadline', async () => {
  active = true
  await attachDebugger(tab + 1)
  const requested = Promise.withResolvers<void>()
  respond = (method) => {
    if (method === 'Page.getFrameTree') return { frameTree: { frame } }
    if (method === 'Page.captureScreenshot') {
      requested.resolve()

      return never
    }
  }
  const limit = deadline()
  const capturing = captureTabScreenshot(tab, allowed(limit.signal), limit.signal)
  const rejected = capturing.catch((error: unknown) => error)

  await requested.promise
  limit.abort(new Error('deadline'))
  expect(await rejected).toMatchObject({ message: 'deadline' })
  expect(deleted).toEqual([tab])
  await detachDebugger(tab + 1)
})
