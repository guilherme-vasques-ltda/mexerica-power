import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mock, test } from 'node:test'

test('a frame below the app loses WebRTC before its page runs', async () => {
  const scripts: { func: (...args: never[]) => void; args?: unknown[] }[] = []

  mock.module('electron', {
    namedExports: {
      contextBridge: {
        executeInMainWorld: (script: (typeof scripts)[number]) => scripts.push(script),
      },
    },
  })
  const { WEBRTC_GLOBALS, lockSubFrame } = await import('./subframe-lock.ts')

  lockSubFrame()
  assert.equal(scripts.length, 1)
  const page = globalThis as unknown as Record<string, unknown>
  const constructor = () => undefined

  for (const name of WEBRTC_GLOBALS) {
    Object.defineProperty(page, name, { configurable: true, writable: true, value: constructor })
  }
  ;(scripts[0].func as (names: string[]) => void)(...((scripts[0].args ?? []) as [string[]]))
  for (const name of WEBRTC_GLOBALS) {
    assert.equal(page[name], undefined, name)
    assert.equal(Reflect.set(page, name, constructor), false, `${name} cannot be put back`)
    assert.equal(
      Reflect.deleteProperty(page, name),
      false,
      `${name} cannot be deleted to reach the original`,
    )
  }
  assert.equal(typeof page.fetch, 'function')
})

test('only the app’s own page gets the API; every other frame is locked', () => {
  const preload = readFileSync(join(import.meta.dirname, '..', 'preload.ts'), 'utf8')
  const windows = readFileSync(join(import.meta.dirname, '..', 'main', 'windows.ts'), 'utf8')

  const mainFrame = preload.match(
    /if \(process\.isMainFrame\) \{\n([\s\S]*?)\n\} else lockSubFrame\(\)/,
  )?.[1]

  assert.ok(mainFrame)
  assert.equal(preload.match(/exposeInMainWorld/g)?.length, 2)
  assert.match(mainFrame, /const hud = process\.argv\.includes\('--mexerica-skyberga=hud'\)/)
  assert.match(mainFrame, /if \(!hud\) contextBridge\.exposeInMainWorld\('api', api\)/)
  assert.match(
    mainFrame,
    /if \(hud \|\| process\.argv\.includes\('--mexerica-skyberga=app'\)\) \{\s+const bridge = createSkybergaPreloadApi\(ipcRenderer, true\)\s+if \(bridge\) contextBridge\.exposeInMainWorld\('mexericaSkyberga', bridge\)\s+\}/,
  )
  assert.match(windows, /nodeIntegrationInSubFrames: true/)
  assert.match(windows, /nodeIntegration: false/)
  assert.match(windows, /contextIsolation: true/)
})
