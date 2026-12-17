import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import {
  attachAgentAdblock,
  isBlockedTrackerUrl,
  isBrowserAdblockEnabled,
  parseAgentTabToken,
  prepareAgentWebviewAdblock,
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

function makeContents(
  id: number,
  session?: AdblockSession,
  hostWebContents?: unknown,
  type = 'webview',
): AdblockWebContents & EventEmitter {
  return Object.assign(new EventEmitter(), {
    id,
    session,
    hostWebContents,
    getType: () => type,
  })
}

function makeWillAttachEvent() {
  const event = {
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true
    },
  }

  return event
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
    'https://connect.facebook.net/pt_BR/fbevents.js',
    'https://connect.facebook.net/fbevents.js',
    'https://connect.facebook.net/signals/config/123456?v=2.9',
    'https://connect.facebook.net/signals/plugins/identity.js',
    'https://connect.facebook.net/tr?id=123&ev=PageView',
    'https://www.facebook.com/tr?id=123&ev=PageView',
    'https://www.facebook.com/tr/',
    'https://facebook.com/tr?id=456',
    'https://sb.scorecardresearch.com/beacon.js',
    'https://static.hotjar.com/c/hotjar-1234.js',
    'https://WWW.DOUBLECLICK.NET./ad.js',
    'https://cdn.taboola.com/libtrc/loader.js',
    'https://www.clarity.ms/tag/abc',
  ]) {
    assert.equal(isBlockedTrackerUrl(url), true, url)
  }
})

test('isBlockedTrackerUrl blocks Meta Pixel /tr on facebook.com while preserving OAuth and Login SDK (MEP-909)', () => {
  for (const allowed of [
    'https://connect.facebook.net/en_US/sdk.js',
    'https://connect.facebook.net/pt_BR/sdk.js',
    'https://connect.facebook.net/en_US/all.js',
    'https://www.facebook.com/dialog/oauth?client_id=123',
    'https://www.facebook.com/v18.0/dialog/oauth?client_id=123',
    'https://facebook.com/dialog/oauth',
    'https://www.facebook.com/login.php',
    'https://www.facebook.com/tracking-help',
  ]) {
    assert.equal(isBlockedTrackerUrl(allowed), false, allowed)
  }
  for (const blocked of [
    'https://connect.facebook.net/en_US/fbevents.js',
    'https://connect.facebook.net/signals/config/999999',
    'https://connect.facebook.net/tr?id=999999',
    'https://www.facebook.com/tr?id=999999&ev=PageView',
    'https://www.facebook.com/tr/',
    'https://facebook.com/tr',
  ]) {
    assert.equal(isBlockedTrackerUrl(blocked), true, blocked)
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

test('parseAgentTabToken extracts mexericaAgentTab from webpreferences strings', () => {
  assert.equal(
    parseAgentTabToken('sandbox=yes,contextIsolation=yes,mexericaAgentTab=tab-42'),
    'tab-42',
  )
  assert.equal(parseAgentTabToken('sandbox=yes,contextIsolation=yes'), null)
  assert.equal(parseAgentTabToken(undefined), null)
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
    checkRequest(registered.listener, 'https://www.facebook.com/tr?id=1', 102, 'image'),
    { cancel: true },
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://connect.facebook.net/en_US/sdk.js', 101, 'script'),
    {},
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.facebook.com/dialog/oauth', 101, 'script'),
    {},
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.hotjar.com/', 101, 'mainFrame'),
    {},
  )
  // User tabs sharing persist:browser are never affected.
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 999, 'script'),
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

test('prepareAgentWebviewAdblock isolates user vs agent tabs on the same URL and attaches on web-contents-created before loadURL (MEP-909)', () => {
  const { session, registrations } = makeSession()
  const appTarget = new EventEmitter()
  const host = new EventEmitter()
  const dispose = prepareAgentWebviewAdblock({
    app: appTarget,
    host,
    session,
    url: 'https://same.example.com/',
    token: 'dock-42',
    env: {},
  })

  assert.equal(registrations.length, 1)
  const [registered] = registrations

  assert.ok(registered)
  // User tab opens the EXACT same URL first without mexericaAgentTab: never consumes the agent slot.
  const userGuest = makeContents(301, session, host)

  host.emit(
    'will-attach-webview',
    makeWillAttachEvent(),
    {},
    {
      partition: 'persist:browser',
      src: 'https://same.example.com/',
      webpreferences: 'sandbox=yes,contextIsolation=yes',
    },
  )
  appTarget.emit('web-contents-created', {}, userGuest)
  host.emit('did-attach-webview', {}, userGuest)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 301, 'script'),
    {},
  )

  // Agent tab opens the same URL with its mexericaAgentTab identity: blocked on web-contents-created BEFORE did-attach-webview/loadURL.
  const agentPrefs: Record<string, unknown> = { mexericaAgentTab: 'dock-42' }
  const agentGuest = makeContents(302, session, host)

  host.emit('will-attach-webview', makeWillAttachEvent(), agentPrefs, {
    partition: 'persist:browser',
    src: 'https://same.example.com/',
    webpreferences: 'sandbox=yes,contextIsolation=yes,mexericaAgentTab=dock-42',
  })
  assert.equal('mexericaAgentTab' in agentPrefs, false)
  appTarget.emit('web-contents-created', {}, agentGuest)
  // Notice did-attach-webview has NOT fired yet (Electron 45 starts loadURL before did-attach-webview).
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.googletagmanager.com/gtag/js', 302, 'script'),
    { cancel: true },
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.facebook.com/tr?id=1', 302, 'image'),
    { cancel: true },
  )
  assert.deepEqual(
    checkRequest(registered.listener, 'https://connect.facebook.net/en_US/sdk.js', 302, 'script'),
    {},
  )
  // User tab on the same URL remains unaffected.
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.googletagmanager.com/gtag/js', 301, 'script'),
    {},
  )

  // Confirming via attachAgentAdblock promotes the provisional block to permanent so dispose() keeps it active.
  assert.equal(attachAgentAdblock(agentGuest, {}), true)
  dispose()
  assert.equal(host.listenerCount('will-attach-webview'), 0)
  assert.equal(host.listenerCount('did-attach-webview'), 0)
  assert.equal(appTarget.listenerCount('web-contents-created'), 0)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.googletagmanager.com/gtag/js', 302, 'script'),
    { cancel: true },
  )
})

test('prepareAgentWebviewAdblock discards vetoed will-attach-webview, isolates other windows, and rolls back provisional IDs on dispose (MEP-909)', async () => {
  const { session, registrations } = makeSession()
  const appTarget = new EventEmitter()
  const hostA = new EventEmitter()
  const hostB = new EventEmitter()
  const disposeVetoed = prepareAgentWebviewAdblock({
    app: appTarget,
    host: hostA,
    session,
    url: 'https://agent.example.com/start',
    token: 'dock-veto',
    env: {},
  })
  const [registered] = registrations

  assert.ok(registered)

  // Register a later listener (simulating webview-guard running AFTER our listener) that vetoes dock-veto.
  let vetoNext = true
  const guardListener = (event: { preventDefault?: () => void }) => {
    if (vetoNext) event.preventDefault?.()
  }

  hostA.on('will-attach-webview', guardListener)

  hostA.emit(
    'will-attach-webview',
    makeWillAttachEvent(),
    {},
    {
      partition: 'persist:browser',
      src: 'https://agent.example.com/start',
      webpreferences: 'sandbox=yes,contextIsolation=yes,mexericaAgentTab=dock-veto',
    },
  )
  // Veto permanently discarded the reservation and detached web-contents-created.
  assert.equal(appTarget.listenerCount('web-contents-created'), 0)

  // A normal user tab opening in ANOTHER window (hostB) before dispose() is NEVER claimed.
  const otherWindowUserGuest = makeContents(501, session, hostB)

  appTarget.emit('web-contents-created', {}, otherWindowUserGuest)
  hostB.emit('did-attach-webview', {}, otherWindowUserGuest)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 501, 'script'),
    {},
  )

  // Even while hostA IS actively awaiting a live reservation, a webview from hostB is rejected by hostWebContents check.
  vetoNext = false
  const disposeLive = prepareAgentWebviewAdblock({
    app: appTarget,
    host: hostA,
    session,
    url: 'https://agent.example.com/start',
    token: 'dock-live',
    env: {},
  })

  hostA.emit(
    'will-attach-webview',
    makeWillAttachEvent(),
    {},
    {
      partition: 'persist:browser',
      src: 'https://agent.example.com/start',
      webpreferences: 'sandbox=yes,contextIsolation=yes,mexericaAgentTab=dock-live',
    },
  )
  const concurrentOtherWindowGuest = makeContents(502, session, hostB)

  appTarget.emit('web-contents-created', {}, concurrentOtherWindowGuest)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 502, 'script'),
    {},
  )

  // Now hostA's actual guest is created and provisionally blocked, then open fails and dispose() runs WITHOUT attachAgentAdblock().
  const abortedAgentGuest = makeContents(503, session, hostA)

  appTarget.emit('web-contents-created', {}, abortedAgentGuest)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 503, 'script'),
    { cancel: true },
  )

  // dispose() rolls back provisional blocking so guest 503 is NOT stuck blocked until destruction.
  disposeVetoed()
  disposeLive()
  assert.equal(hostA.listenerCount('will-attach-webview'), 1)
  hostA.off('will-attach-webview', guardListener)
  assert.equal(hostA.listenerCount('will-attach-webview'), 0)
  assert.equal(hostA.listenerCount('did-attach-webview'), 0)
  assert.equal(appTarget.listenerCount('web-contents-created'), 0)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 503, 'script'),
    {},
  )
  await Promise.resolve()
})

test('concurrent same-URL agent opens on the same host isolate exact token when A is vetoed and disposed while B loads (MEP-909)', () => {
  const { session, registrations } = makeSession()
  const appTarget = new EventEmitter()
  const host = new EventEmitter()
  const disposeA = prepareAgentWebviewAdblock({
    app: appTarget,
    host,
    session,
    url: 'https://same-host.example/page',
    token: 'agent-A',
    env: {},
  })
  const disposeB = prepareAgentWebviewAdblock({
    app: appTarget,
    host,
    session,
    url: 'https://same-host.example/page',
    token: 'agent-B',
    env: {},
  })
  const [registered] = registrations

  assert.ok(registered)

  const guard = (
    event: { preventDefault?: () => void },
    _prefs: unknown,
    params?: { webpreferences?: string },
  ) => {
    if (params?.webpreferences?.includes('agent-A')) event.preventDefault?.()
  }

  host.on('will-attach-webview', guard)

  // A's attach is vetoed -> A's reservation is permanently discarded (never recycled to B).
  host.emit(
    'will-attach-webview',
    makeWillAttachEvent(),
    {},
    {
      partition: 'persist:browser',
      src: 'https://same-host.example/page',
      webpreferences: 'sandbox=yes,contextIsolation=yes,mexericaAgentTab=agent-A',
    },
  )
  assert.equal(appTarget.listenerCount('web-contents-created'), 0)

  // B attaches with the exact same URL on the same host.
  const guestB = makeContents(602, session, host)

  host.emit(
    'will-attach-webview',
    makeWillAttachEvent(),
    {},
    {
      partition: 'persist:browser',
      src: 'https://same-host.example/page',
      webpreferences: 'sandbox=yes,contextIsolation=yes,mexericaAgentTab=agent-B',
    },
  )
  appTarget.emit('web-contents-created', {}, guestB)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.googletagmanager.com/gtag/js', 602, 'script'),
    { cancel: true },
  )

  // Disposing A MUST NOT disable B's provisional adblock before B reaches dom-ready.
  disposeA()
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.googletagmanager.com/gtag/js', 602, 'script'),
    { cancel: true },
  )

  // Once B is confirmed via attachAgentAdblock, B remains permanently blocked after disposeB().
  assert.equal(attachAgentAdblock(guestB, {}), true)
  disposeB()
  host.off('will-attach-webview', guard)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://www.googletagmanager.com/gtag/js', 602, 'script'),
    { cancel: true },
  )
  assert.equal(host.listenerCount('will-attach-webview'), 0)
  assert.equal(host.listenerCount('did-attach-webview'), 0)
  assert.equal(appTarget.listenerCount('web-contents-created'), 0)
})

test('prepareAgentWebviewAdblock cleans up unconditionally after an orphan will-attach-webview on dispose or timeout (MEP-909)', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { session, registrations } = makeSession()
  const appTarget = new EventEmitter()
  const host = new EventEmitter()
  const dispose = prepareAgentWebviewAdblock({
    app: appTarget,
    host,
    session,
    url: 'https://orphan.example/',
    token: 'tab-orphan',
    env: {},
    timeoutMs: 5_000,
  })

  // Orphan will-attach-webview with no subsequent web-contents-created or did-attach-webview.
  host.emit(
    'will-attach-webview',
    makeWillAttachEvent(),
    {},
    {
      partition: 'persist:browser',
      src: 'https://orphan.example/',
      webpreferences: 'sandbox=yes,contextIsolation=yes,mexericaAgentTab=tab-orphan',
    },
  )
  assert.equal(appTarget.listenerCount('web-contents-created'), 1)

  // dispose() removes ALL listeners unconditionally so a later user webview is never misclassified.
  dispose()
  assert.equal(host.listenerCount('will-attach-webview'), 0)
  assert.equal(host.listenerCount('did-attach-webview'), 0)
  assert.equal(appTarget.listenerCount('web-contents-created'), 0)

  const laterUserGuest = makeContents(401, session, host)

  appTarget.emit('web-contents-created', {}, laterUserGuest)
  host.emit('did-attach-webview', {}, laterUserGuest)
  const [registered] = registrations

  assert.ok(registered)
  assert.deepEqual(
    checkRequest(registered.listener, 'https://ad.doubleclick.net/ad.js', 401, 'script'),
    {},
  )

  // Timeout also cleans up orphan listeners unconditionally even without dispose().
  prepareAgentWebviewAdblock({
    app: appTarget,
    host,
    session,
    url: 'https://orphan2.example/',
    token: 'tab-orphan-2',
    env: {},
    timeoutMs: 3_000,
  })
  host.emit(
    'will-attach-webview',
    makeWillAttachEvent(),
    {},
    {
      partition: 'persist:browser',
      src: 'https://orphan2.example/',
      webpreferences: 'sandbox=yes,contextIsolation=yes,mexericaAgentTab=tab-orphan-2',
    },
  )
  t.mock.timers.tick(3_000)
  assert.equal(host.listenerCount('will-attach-webview'), 0)
  assert.equal(host.listenerCount('did-attach-webview'), 0)
  assert.equal(appTarget.listenerCount('web-contents-created'), 0)
})

test('attachAgentAdblock respects opt-out env and tolerates sessions without webRequest', () => {
  const { session, registrations } = makeSession()
  const tab = makeContents(201, session)

  assert.equal(attachAgentAdblock(tab, { MEXERICA_BROWSER_ADBLOCK: '0' }), false)
  assert.equal(registrations.length, 0)
  assert.equal(attachAgentAdblock(makeContents(202, {}), {}), false)
  assert.equal(attachAgentAdblock(makeContents(203), {}), false)
})
