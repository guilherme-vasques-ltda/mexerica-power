import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ABOUT_UPDATES_SECTION,
  copyDesktopAboutVersion,
  openDesktopAboutLink,
  readDesktopAboutVersion,
} from './about.ts'

test('reads the installed app version, not remote release or account metadata', async () => {
  assert.equal(await readDesktopAboutVersion(async () => '0.176.0'), '0.176.0')
  assert.equal(await readDesktopAboutVersion(async () => 'unavailable'), null)
  assert.equal(
    await readDesktopAboutVersion(() => Promise.reject(new Error('native bridge unavailable'))),
    null,
  )
  assert.equal(ABOUT_UPDATES_SECTION, 'device.updates')
})

test('uses the external opener only for a listed destination and handles refusal', async () => {
  const opened: string[] = []
  const open = async (url: string) => {
    opened.push(url)
  }

  assert.equal(await openDesktopAboutLink('es-AR', 'privacy', open), 'done')
  assert.deepEqual(opened, ['https://mexerica.app/es/privacy/'])
  const invalid = 'https://untrusted.invalid' as Parameters<typeof openDesktopAboutLink>[1]

  assert.equal(await openDesktopAboutLink('en', invalid, open), 'unavailable')
  assert.equal(opened.length, 1)
  assert.equal(
    await openDesktopAboutLink('en', 'privacy', async () => {
      throw new Error('denied')
    }),
    'failed',
  )
})

test('copy calls the clipboard with only the installed version and its original receiver', async () => {
  const clipboard = {
    async writeText(value: string) {
      assert.equal(this, clipboard)
      assert.equal(value, '0.176.0')
    },
  }

  assert.equal(await copyDesktopAboutVersion('0.176.0', clipboard), 'done')
  assert.equal(await copyDesktopAboutVersion(null, clipboard), 'unavailable')
})
