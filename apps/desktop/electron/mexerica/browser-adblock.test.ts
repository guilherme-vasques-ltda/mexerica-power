import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import {
  attachAgentAdblock,
  isBlockedTrackerUrl,
  isBrowserAdblockEnabled,
} from './browser-adblock.ts'

import type { AdblockSession, AdblockWebContents } from './browser-adblock.ts'

type Listener = Parameters<
  NonNullable<NonNullable<AdblockSession['webRequest']>['onBeforeRequest']>
>[1]

function makeSession() {
  const registrations: { filter: { urls: string[] }; listener: Listener }[] = []
  const session: AdblockSession = {
    webRequest: {
      onBeforeRequest: (filter, listener) => {
        registrations.push({ filter, listener })
      },
    },
  }

  return { session, registrations }
}

function makeContents(id: number, session?: AdblockSession): AdblockWebContents & EventEmitter {
  return Object.assign(new EventEmitter(), { id, session })
}

function checkRequest(
  listener: Listener,
  url: string,
  webContentsId?: number,
  resourceType: Parameters<Listener>[0]['resourceType'] = 'script',
): { cancel?: boolean } {
  let result: { cancel?: boolean } = {}

  listener({ url, webContentsId, resourceType }, (response) => {
    result = response
  })

  return result
}

test('isBlockedTrackerUrl blocks known tracker and ad domains and their subdomains', () => {
  for (const url of [
    'https://doubleclick.net/pixel.gif',
    'https://ad.doubleclick.net/ddm/trackimp',
    'https://stats.g.doubleclick.net/j/collect',
    'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
    'http://www.google-analytics.com/analytics.js',
    'https://www.googletagmanager.com/gtag/js?id=G-123',
    'https://connect.facebook.net/en_US/fbevents.js',
    'https://sb.scorecardresearch.com/beacon.js',
    'https://static.hotjar.com/c/hotjar-1234.js',
    'https://WWW.DOUBLECLICK.NET./ad.js',
    'https://cdn.taboola.com/libtrc/loader.js',
    'https://www.clarity.ms/tag/abc',
  ]) {
    assert.equal(isBlockedTrackerUrl(url), true, url)
  }
})

test('isBlockedTrackerUrl avoids false positives on lookalike hosts, queries, OAuth and CDNs', () => {
  for (const url of [
    'https://my-doubleclick-safe.com/app.js',
    'https://notdoubleclick.net/app.js',
    'https://doubleclick.net.example.com/ad.js',
    'https://example.com/?next=https://doubleclick.net',
    'https://example.com/google-analytics.com/app.js',
    'https://accounts.google.com/o/oauth2/v2/auth',
    'https://appleid.apple.com/auth/authorize',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    'https://github.com/login/oauth/authorize',
    'https://analytics.google.com/analytics/web/',
    'https://tagmanager.google.com/',
    'https://cdn.jsdelivr.net/npm/react/index.js',
    'https://challenges.cloudflare.com/turnstile/v0/api.js',
    'https://js.stripe.com/v3/',
  ]) {
    assert.equal(isBlockedTrackerUrl(url), false, url)
  }
})

test('isBlockedTrackerUrl never blocks localhost, loopback or non-HTTP(S) URLs', () => {
  for (const url of [
    'http://localhost:3000/doubleclick.net',
    'http://127.0.0.1:8080/track',
    'http://[::1]:5173/pixel',
    'http://0.0.0.0:3000/ad',
    'http://app.localhost:3000/analytics',
    'file:///tmp/doubleclick.net/index.html',
    'chrome-extension://abcdefghijklmnop/doubleclick.net.js',
    'data:text/plain,https://doubleclick.net',
    'blob:https://doubleclick.net/1234',
    'wss://doubleclick.net/socket',
    'about:blank',
    '',
    'not a valid url',
  ]) {
    assert.equal(isBlockedTrackerUrl(url), false, url)
  }
})

test('isBrowserAdblockEnabled is enabled by default and respects opt-out env values', () => {
  assert.equal(isBrowserAdblockEnabled({}), true)
  assert.equal(isBrowserAdblockEnabled({ MEXERICA_BROWSER_ADBLOCK: '1' }), true)
  assert.equal(isBrowserAdblockEnabled({ MEXERICA_BROWSER_ADBLOCK: 'true' }), true)
  for (const value of ['0', 'false', 'FALSE', ' off ', 'no', 'disabled']) {
    assert.equal(isBrowserAdblockEnabled({ MEXERICA_BROWSER_ADBLOCK: value }), false, value)
  }
})

test('attachAgentAdblock attaches once per session and filters only tracked agent tabs', () => {
  const { session, registrations } = makeSession()
  const tab1 = makeContents(101, session)
  const tab2 = makeContents(102, session)

  assert.equal(attachAgentAdblock(tab1, {}), true)
  assert.equal(attachAgentAdblock(tab2, {}), true)
  assert.equal(registrations.length, 1)
  const [registered] = registrations

  assert.ok(registered)
  assert.deepEqual(registered.filter, { urls: ['*://*/*'] })
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 101, 'script'),
    { cancel: true },
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://static.hotjar.com/c/h.js', 102, 'script'),
    { cancel: true },
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://accounts.google.com/signin', 101, 'script'),
    {},
  )
  // Top-level mainFrame navigation stays allowed so an agent can visit a SaaS dashboard if asked.
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.hotjar.com/', 101, 'mainFrame'),
    {},
  )
  // User tabs sharing persist:browser are never affected.
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 999, 'script'),
    {},
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', undefined, 'script'),
    {},
  )
  // Destroying an agent tab unregisters its id cleanly.
  tab1.emit('destroyed')
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 101, 'script'),
    {},
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 102, 'script'),
    { cancel: true },
  )
})

test('attachAgentAdblock respects opt-out env and tolerates sessions without webRequest', () => {
  const { session, registrations } = makeSession()
  const tab = makeContents(201, session)

  assert.equal(attachAgentAdblock(tab, { MEXERICA_BROWSER_ADBLOCK: '0' }), false)
  assert.equal(registrations.length, 0)
  assert.equal(attachAgentAdblock(makeContents(202, {}), {}), false)
  assert.equal(attachAgentAdblock(makeContents(203), {}), false)
})
