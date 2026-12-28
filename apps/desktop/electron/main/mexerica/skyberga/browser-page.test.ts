// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'

import { registerOwnOrigins } from '../../../mexerica/own-desktop.ts'
import { ordinaryOrigin, ordinaryPage } from './browser-page.ts'
import { PAYMENT_DOMAINS } from './payment-surfaces.ts'

const shows = (...pages: unknown[]) => ordinaryPage(pages)

afterEach(() => registerOwnOrigins(() => []))

test('an ordinary site and an empty tab are named by the browser', () => {
  assert.equal(shows('https://example.com/'), 'https://example.com/')
  assert.equal(shows('http://localhost:8765/'), 'http://localhost:8765/')
  assert.equal(shows('about:blank'), 'about:blank')
  assert.equal(shows('chrome://newtab/'), 'chrome://newtab/')
})

test('a page the browser opens after an update holds nothing back, but only its own does', () => {
  assert.equal(shows('chrome://whats-new/'), 'chrome://whats-new/')
  assert.equal(shows('edge://welcome/'), 'edge://welcome/')
  assert.equal(shows('chrome://whats-new/', 'chrome://settings/'), null)
  assert.equal(shows('chrome-extension://whats-new/'), null)
  assert.equal(ordinaryOrigin(['chrome://whats-new/']), null)
})

test('a form only belongs to one known web origin, never a blank tab or an app', () => {
  assert.equal(ordinaryOrigin(['https://lab.test:8080/form?name=A']), 'https://lab.test:8080')
  for (const pages of [
    undefined,
    [],
    ['https://lab.test/', 'https://other.test/'],
    ['https://lab.test/', 'file:///'],
    ['about:blank'],
    ['chrome://newtab/'],
    ['https://vault.bitwarden.com/'],
  ])
    assert.equal(ordinaryOrigin(pages), null)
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

test('every payment site of the fixed lock stays out of reach, whatever its title says', () => {
  assert.ok(PAYMENT_DOMAINS.includes('bancobrasil.com.br'))
  for (const domain of PAYMENT_DOMAINS)
    for (const page of [`https://${domain}/`, `https://conta.${domain}/`, `https://${domain}./`])
      assert.equal(shows(page), null, page)
})

test('password managers on the web stay out of reach, and a lookalike name does not count', () => {
  for (const page of [
    'https://passwords.google.com/',
    'https://vault.bitwarden.com/',
    'https://my.1password.com/',
    'https://pass.proton.me/',
  ])
    assert.equal(shows(page), null, page)
  assert.equal(shows('https://not1password.com/'), 'https://not1password.com/')
  assert.equal(shows('https://mail.google.com/'), 'https://mail.google.com/')
})

test('no answer, an unreadable one and a window without pages are refused', () => {
  assert.equal(shows(), null)
  assert.equal(shows(3), null)
  assert.equal(shows('not an address'), null)
  assert.equal(ordinaryPage(undefined), null)
  assert.equal(ordinaryPage('https://example.com/'), null)
})
