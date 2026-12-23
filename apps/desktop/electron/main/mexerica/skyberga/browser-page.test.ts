// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'

import { registerOwnOrigins } from '../../../mexerica/own-desktop.ts'
import { ordinaryPage } from './browser-page.ts'

const window = { appPid: 42, windowId: 7 }
const shows = (...pages: unknown[]) =>
  ordinaryPage('guard', window, () => JSON.stringify({ pages }))

afterEach(() => registerOwnOrigins(() => []))

test('an ordinary site and an empty tab are named by the browser', () => {
  assert.equal(shows('https://example.com/'), 'https://example.com/')
  assert.equal(shows('http://localhost:8765/'), 'http://localhost:8765/')
  assert.equal(shows('about:blank'), 'about:blank')
  assert.equal(shows('chrome://newtab/'), 'chrome://newtab/')
})

test('the guard is asked about that exact window', () => {
  let asked: string[] = []

  ordinaryPage('guard', window, (_, args) => {
    asked = args

    return '{}'
  })
  assert.deepEqual(asked, ['--page', '42', '7'])
})

test('a page of the app stays out of reach, alone or beside another page', () => {
  registerOwnOrigins(() => ['http://127.0.0.1:4100', 'https://team.example.com'])

  assert.equal(shows('http://localhost:4100/'), null)
  assert.equal(shows('https://team.example.com/'), null)
  assert.equal(shows('https://example.com/', 'https://team.example.com/'), null)
  assert.equal(shows('app://./'), null)
})

test('banks, browser settings, saved passwords, extensions and files stay out of reach', () => {
  for (const page of [
    'https://www.nubank.com.br/',
    'chrome://settings/',
    'chrome://password-manager/',
    'chrome-extension://abcdefghijklmnop/',
    'file:',
  ])
    assert.equal(shows(page), null, page)
})

test('no answer, an unreadable one and a window without pages are refused', () => {
  assert.equal(shows(), null)
  assert.equal(shows(3), null)
  assert.equal(shows('not an address'), null)
  assert.equal(
    ordinaryPage('guard', window, () => 'nope'),
    null,
  )
  assert.equal(
    ordinaryPage('guard', window, () => {
      throw new Error('exit 1')
    }),
    null,
  )
})
