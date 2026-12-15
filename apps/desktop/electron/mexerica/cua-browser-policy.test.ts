import assert from 'node:assert/strict'
import { test } from 'node:test'

import { allowedWebUrl, evaluateBrowserTarget, normalizeOrigin } from './cua-browser-policy.ts'

const policy = {
  allowedOrigins: [
    'https://example.test',
    'https://frame.test:8443',
    'http://example.test',
    'https://denied.test',
  ],
  blockedOrigins: ['https://denied.test'],
  allowLocalNetwork: false,
}

test('browser policy uses exact scheme, port and host and gives blocks precedence', () => {
  assert.equal(normalizeOrigin('https://EXAMPLE.test:443/'), 'https://example.test')
  assert.ok(allowedWebUrl(policy, 'http://example.test/path'))
  assert.ok(allowedWebUrl(policy, 'https://frame.test:8443/'))
  for (const url of [
    'https://frame.test/',
    'https://sub.example.test/',
    'https://denied.test/',
    'https://user:pass@example.test/',
    'chrome://settings/',
    'about:blank',
    'data:text/html,hi',
  ])
    assert.equal(allowedWebUrl(policy, url), undefined, url)
})

test('browser policy rejects private address syntax by default even if listed', () => {
  for (const url of [
    'https://127.1',
    'https://[::1]',
    'https://169.254.1.1',
    'https://app.local',
    'https://intranet',
  ]) {
    const origin = new URL(url).origin

    assert.equal(allowedWebUrl({ ...policy, allowedOrigins: [origin] }, url), undefined)
  }
})

test('every ancestor in the frame chain needs permission', () => {
  const target = {
    topLevelUrl: 'https://example.test/',
    ancestorUrls: ['https://frame.test:8443/path'],
    frameUrl: 'https://example.test/inside',
    documentId: 'document',
    operation: 'chrome_read',
  } as const

  assert.equal(evaluateBrowserTarget(policy, target).allow, true)
  assert.equal(
    evaluateBrowserTarget(policy, { ...target, ancestorUrls: ['https://denied.test'] }).allow,
    false,
  )
  assert.equal(evaluateBrowserTarget(policy, { ...target, frameUrl: 'about:blank' }).allow, false)
})
