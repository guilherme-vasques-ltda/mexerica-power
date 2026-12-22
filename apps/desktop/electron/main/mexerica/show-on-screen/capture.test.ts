import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type { SourcesOptions } from 'electron'
import type * as Capture from './capture.ts'

let capture: typeof Capture

before(async () => {
  mock.module('electron', { namedExports: { BrowserWindow: {}, desktopCapturer: {} } })
  capture = await import('./capture.ts')
})

const display = { id: 7, scaleFactor: 2, size: { width: 1440, height: 900 } }
const thumbnail = { isEmpty: () => false }

function env(windows: string[][], patch: Partial<Capture.FreezeEnv> = {}) {
  const asked: string[] = []
  const sizes: unknown[] = []

  return {
    asked,
    sizes,
    value: {
      platform: 'win32',
      sessionType: undefined,
      held: () => false,
      permissionBlocked: async () => false,
      frontProtected: () => false,
      protectedNames: () => ['bitwarden', 'itau'],
      ownSourceIds: () => ['window:1:0'],
      displays: () => [display],
      display: () => display,
      getSources: async ({ types, thumbnailSize }: SourcesOptions) => {
        asked.push(types[0]!)
        if (types[0] === 'window')
          return (windows.length > 1 ? windows.shift()! : windows[0]!).map((name, index) => ({
            id: `window:${String(index + 1)}:0`,
            name,
          }))
        sizes.push(thumbnailSize)

        return [{ id: 'screen:0:0', display_id: '7', thumbnail }]
      },
      ...patch,
    } as unknown as Capture.FreezeEnv,
  }
}

test('reads the screen under the pointer in its own pixels', async () => {
  const e = env([['Mexerica', 'Planilha de testes']])
  const frozen = await capture.freezeScreen(e.value)

  assert.equal(frozen.ok, true)
  assert.deepEqual(e.sizes, [{ width: 2880, height: 1800 }])
})

test('a protected window on screen, before or while it is read, refuses the picture', async () => {
  const open = env([['Mexerica', 'Bitwarden']])

  assert.deepEqual(await capture.freezeScreen(open.value), { ok: false, reason: 'protected' })
  assert.deepEqual(open.asked, ['window'])
  const late = env([['Mexerica'], ['Mexerica', 'Itaú - Extrato']])

  assert.deepEqual(await capture.freezeScreen(late.value), { ok: false, reason: 'protected' })
  for (const patch of [{ held: () => true }, { frontProtected: () => true }])
    assert.deepEqual(await capture.freezeScreen(env([[]], patch).value), {
      ok: false,
      reason: 'protected',
    })
})

test('a denied permission, Wayland and a failed read each say so without a picture', async () => {
  const denied = env([[]], { permissionBlocked: async () => true })

  assert.deepEqual(await capture.freezeScreen(denied.value), { ok: false, reason: 'permission' })
  assert.deepEqual(denied.asked, [])
  const wayland = env([[]], { platform: 'linux', sessionType: 'wayland' })

  assert.deepEqual(await capture.freezeScreen(wayland.value), { ok: false, reason: 'unsupported' })
  assert.deepEqual(wayland.asked, [])
  const broken = env([[]], { getSources: () => Promise.reject(new Error('no')) })

  assert.deepEqual(await capture.freezeScreen(broken.value), { ok: false, reason: 'failed' })
})

test('two screens are told apart by id, or by order when the system gives none', () => {
  const displays = [{ id: 1 }, { id: 2 }]
  const source = (display_id: string, name: string) => ({ display_id, name })

  assert.equal(
    capture.screenSource([source('2', 'b'), source('1', 'a')], displays, { id: 1 })?.name,
    'a',
  )
  assert.equal(
    capture.screenSource([source('', 'a'), source('', 'b')], displays, { id: 2 })?.name,
    'b',
  )
  assert.equal(capture.screenSource([source('9', 'x')], displays, { id: 2 }), undefined)
})

test('the crop stays inside the picture and a malformed area gives nothing', () => {
  const size = { width: 1000, height: 500 }

  assert.deepEqual(capture.cropRect({ x: 0.1, y: 0.2, width: 0.5, height: 0.4 }, size), {
    x: 100,
    y: 100,
    width: 500,
    height: 200,
  })
  assert.deepEqual(capture.cropRect({ x: 1, y: 0.9, width: 1, height: 1 }, size), {
    x: 999,
    y: 450,
    width: 1,
    height: 50,
  })
  const image = {
    getSize: () => size,
    crop: () => ({ toPNG: () => Buffer.from([1, 2]) }),
  } as never

  assert.deepEqual([...capture.cropScreen(image, { x: 0, y: 0, width: 1, height: 1 })!], [1, 2])
  for (const bad of [
    null,
    {},
    { x: -1, y: 0, width: 1, height: 1 },
    { x: 0, y: 0, width: 0, height: 1 },
  ])
    assert.equal(capture.cropScreen(image, bad), null)
})
