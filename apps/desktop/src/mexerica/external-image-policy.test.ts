import assert from 'node:assert/strict'
import test from 'node:test'

import { approvedImages, cardHost, loadsOnItsOwn } from './external-image-policy.ts'

const trust = {
  page: 'https://web.example-server.test/app',
  serverOrigins: ['https://web.example-server.test', 'https://api.example-server.test/'],
}
const loads = (src: string, page = trust.page) => loadsOnItsOwn(src, { ...trust, page })

test('our own servers and the page itself load on their own', () => {
  assert.equal(loads('https://api.example-server.test/files/a.png'), true)
  assert.equal(loads('https://web.example-server.test/a.png'), true)
  assert.equal(loads('/a.png'), true)
  assert.equal(loads('a.png'), true)
})

test('local data needs no network and loads on its own', () => {
  assert.equal(loads('data:image/png;base64,AAAA'), true)
  assert.equal(loads('blob:https://web.example-server.test/1234'), true)
  assert.equal(loads('a.png', 'file:///app/index.html'), true)
})

test('another site waits for a click', () => {
  for (const src of [
    'https://example.com/pixel.png?d=secret',
    'https://cdn.example-server.test/a.png',
    'https://example-server.test/a.png',
    'https://api.example-server.test:8443/a.png',
    'https://api.example-server.test.evil.test/a.png',
    '//example.com/a.png',
  ])
    assert.equal(loads(src), false, src)
})

test('look-alike addresses are not our servers', () => {
  for (const src of [
    'https://api.example-server.test@evil.test/a.png',
    'https://api.example-server.test:pw@evil.test/a.png',
    'https://evil.test/https://api.example-server.test/a.png',
    'https://evil.test/?u=https://api.example-server.test/a.png',
    'http://api.example-server.test/a.png',
  ])
    assert.equal(loads(src), false, src)
})

test('only signed attachment links on R2 load from there', () => {
  const signed = 'https://acct.r2.cloudflarestorage.com/bucket/o.png?X-Amz-Signature=abc'

  assert.equal(loads(signed), true)
  assert.equal(loads('https://acct.r2.cloudflarestorage.com/bucket/o.png'), false)
  assert.equal(
    loads('https://r2.cloudflarestorage.com.evil.test/b/o.png?X-Amz-Signature=abc'),
    false,
  )
  assert.equal(loads(signed.replace('https:', 'http:')), false)
})

test('the origin host and unknown schemes never load', () => {
  assert.equal(loads('https://nuphos.ai/a.png'), false)
  assert.equal(loads('https://cdn.nuphos.ai/_reply-images/0123456789abcdef01234567'), false)
  assert.equal(loads('file:///etc/hosts'), false)
  assert.equal(loads('ftp://example.com/a.png'), false)
})

test('a card names the domain, and only https addresses get one', () => {
  assert.equal(cardHost('https://Example.com./pixel.png', trust.page), 'example.com')
  assert.equal(cardHost('http://example.com/a.png', trust.page), null)
  assert.equal(cardHost('https://user:pw@example.com/a.png', trust.page), null)
  assert.equal(cardHost('https://nuphos.ai/a.png', trust.page), null)
  assert.equal(cardHost('/a.png', trust.page), 'web.example-server.test')
})

test('a click approves only that image', () => {
  const a = 'https://tracker.example.test/a.png'

  assert.equal(approvedImages.has(a), false)
  approvedImages.add(a)
  assert.equal(approvedImages.has(a), true)
  assert.equal(approvedImages.has('https://tracker.example.test/b.png'), false)
})
