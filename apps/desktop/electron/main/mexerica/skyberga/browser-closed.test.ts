// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { browserClosed } from './browser-closed.ts'

const safari = async () => '/Applications/Safari.app'
const list =
  (...paths: string[]) =>
  async () =>
    paths.join('\n')
const web =
  '/System/Library/Frameworks/WebKit.framework/XPCServices/com.apple.WebKit.Networking.xpc/Contents/MacOS/com.apple.WebKit.Networking'
const helper =
  '/Applications/Safari.app/Contents/XPCServices/SafariLaunchAgent.xpc/Contents/MacOS/SafariLaunchAgent'

test('a browser is closed when its own program is not running, wherever macOS keeps it', async () => {
  const closed = (...paths: string[]) => browserClosed(safari, list(...paths), 'darwin')

  assert.equal(await closed('/usr/libexec/logd', web, helper), true)
  assert.equal(await closed(web, '/Applications/Safari.app/Contents/MacOS/Safari'), false)
  assert.equal(
    await closed(
      '/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app/Contents/MacOS/Safari',
    ),
    false,
  )
})

test('a computer that does not say which browser it uses, or what runs, waits as before', async () => {
  const fails = async () => {
    throw new Error('no answer')
  }

  assert.equal(await browserClosed(fails, list(), 'darwin'), false)
  assert.equal(await browserClosed(safari, fails, 'darwin'), false)
  assert.equal(await browserClosed(async () => '', list(), 'darwin'), false)
  assert.equal(await browserClosed(safari, list(), 'win32'), false)
})

test('Windows distinguishes the browser executable from another process with a similar name', async () => {
  const edge = async () => 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  const desktop = '"explorer.exe","123","Console","1","9,000 K"'
  const webview = '"msedgewebview2.exe","456","Console","1","8,000 K"'

  assert.equal(await browserClosed(edge, list(desktop, webview), 'win32'), true)
  assert.equal(
    await browserClosed(edge, list(desktop, '"MSEDGE.EXE","789","Console","1","7,000 K"'), 'win32'),
    false,
  )
  assert.equal(await browserClosed(edge, list('Access denied'), 'win32'), false)
})
