import assert from 'node:assert/strict'
import test from 'node:test'

import { isOriginHostUrl } from './origin-host-guard.ts'

test('images on the origin servers are never loaded, however the address is written', () => {
  for (const url of [
    'https://nuphos.ai/_reply-images/0123456789abcdef01234567',
    'https://nuphos.ai/_reply-images/not-an-id',
    'https://NUPHOS.AI/_reply-images/0123456789abcdef01234567?x=1',
    'https://cdn.nuphos.ai/a.png',
    'https://nuphos.ai./a.png',
    'http://nuphos.ai/a.png',
    '//nuphos.ai/a.png',
  ])
    assert.equal(isOriginHostUrl(url), true, url)
})

test('other images still load', () => {
  for (const url of [
    'https://web.mexerica.app/a.png',
    'https://example.com/nuphos.ai.png',
    'https://notnuphos.ai/a.png',
    'data:image/png;base64,AAAA',
    'relative/a.png',
    undefined,
  ])
    assert.equal(isOriginHostUrl(url), false, String(url))
})
