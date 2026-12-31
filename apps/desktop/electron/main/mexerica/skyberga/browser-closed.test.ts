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
