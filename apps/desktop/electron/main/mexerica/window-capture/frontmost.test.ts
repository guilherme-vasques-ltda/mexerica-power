import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as Frontmost from './frontmost.ts'

let captureFrontmostWindow: typeof Frontmost.captureFrontmostWindow
let isProtectedSurface: typeof Frontmost.isProtectedSurface

before(async () => {
  mock.module('electron', {
    namedExports: {
      BrowserWindow: { getAllWindows: () => [] },
      desktopCapturer: { getSources: async () => [] },
    },
  })
  const mod = await import('./frontmost.ts')

  captureFrontmostWindow = mod.captureFrontmostWindow
  isProtectedSurface = mod.isProtectedSurface
})

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])

const surface = (overrides: Record<string, unknown> = {}) => ({
  windowId: 1,
  appPid: 42,
  identity: 'app-window-1',
  bundleId: 'com.apple.TextEdit',
  appName: 'TextEdit',
  windowTitle: 'Notes',
  focused: true,
  startTime: '1:2',
  windowFrame: { x: 0, y: 0, width: 100, height: 100 },
  ...overrides,
})

test('isProtectedSurface refuses payment, system, password-manager and own apps', () => {
  assert.equal(isProtectedSurface(surface({ bundleId: 'com.nu', appName: 'Nubank' })), true)
  assert.equal(isProtectedSurface(surface({ bundleId: 'com.paypal', appName: 'PayPal' })), true)
  assert.equal(
    isProtectedSurface(surface({ bundleId: 'com.apple.TextEdit', appName: '1Password' })),
    true,
  )
  assert.equal(
    isProtectedSurface(surface({ bundleId: 'computer.mexerica.desktop', appName: 'Mexerica' })),
    true,
  )
  assert.equal(
    isProtectedSurface(
      surface({ bundleId: 'com.apple.Safari', appName: 'Safari', windowTitle: 'Nubank — conta' }),
    ),
    true,
  )
  assert.equal(isProtectedSurface(surface()), false)
})

test('captureFrontmostWindow falls back to the picker off macOS or without helpers', async () => {
  assert.deepEqual(await captureFrontmostWindow({ platform: 'win32' }), { kind: 'picker' })
  assert.deepEqual(
    await captureFrontmostWindow({ platform: 'darwin', root: '/x', exists: () => false }),
    { kind: 'picker' },
  )
})

test('captureFrontmostWindow refuses protected windows', async () => {
  const result = await captureFrontmostWindow({
    platform: 'darwin',
    root: '/x',
    exists: () => true,
    surface: () => surface({ bundleId: 'com.nu', appName: 'Nubank' }),
  })

  assert.deepEqual(result, { kind: 'refused' })
})

test('captureFrontmostWindow delivers the image without text when OCR fails', async () => {
  const result = await captureFrontmostWindow({
    platform: 'darwin',
    root: '/x',
    exists: () => true,
    surface: () => surface(),
    capture: () => async () => png,
    ocr: () => async () => ({ ok: false, error: 'quick_protected_app' }) as const,
  })

  assert.equal(result.kind, 'captured')
  if (result.kind === 'captured') {
    assert.deepEqual(result.bytes, png)
    assert.equal(result.text, '')
    assert.equal(result.count, 0)
  }
})

test('captureFrontmostWindow returns OCR text through windowText', async () => {
  const result = await captureFrontmostWindow({
    platform: 'darwin',
    root: '/x',
    exists: () => true,
    surface: () => surface(),
    capture: () => async () => png,
    ocr: () => async () => ({
      ok: true,
      observationId: 'o',
      labels: [
        {
          text: 'Hello',
          rect: { x: 0, y: 0, width: 40, height: 16 },
          windowId: 1,
        },
      ],
    }),
  })

  assert.equal(result.kind, 'captured')
  if (result.kind === 'captured') {
    assert.equal(result.text, 'Hello')
    assert.equal(result.count, 1)
  }
})

test('captureFrontmostWindow honours apps the person protected', async () => {
  const result = await captureFrontmostWindow({
    platform: 'darwin',
    root: '/x',
    exists: () => true,
    userApps: [{ bundleId: 'com.apple.TextEdit', name: 'TextEdit' }],
    surface: () => surface(),
    capture: () => async () => png,
  })

  assert.deepEqual(result, { kind: 'refused' })
})
