// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { confirmReason } from './confirm-policy.ts'
import { validateInstantUrl } from './instant.ts'
import { knownSite, knownSites, nameKey } from './open-names.ts'

test('known sites answer to the spoken and the written name, and nothing else', () => {
  for (const name of ['YouTube', 'youtube', 'you tube', 'You-Tube'])
    assert.equal(knownSite(name), 'https://www.youtube.com/', name)
  for (const name of ['', 'banco', 'youtube music', 'youtube.com', 'constructor', '__proto__'])
    assert.equal(knownSite(name), null, name)
})

test('every listed site is a plain https address that needs no confirmation', () => {
  for (const url of knownSites()) {
    assert.deepEqual(validateInstantUrl(url), { ok: true, url }, url)
    assert.ok(url.startsWith('https://'), url)
    assert.equal(confirmReason({ url }), null, url)
  }
})

test('names compare without case, accents, spaces, hyphens or invisible marks', () => {
  assert.equal(nameKey('\u200ePré-Visualização'), nameKey('previsualizacao'))
})
