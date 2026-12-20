import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkAllowedDomains, originAllowed } from './domains.ts'

test('keeps 1 to 10 exact https origins, canonical, deduplicated and in ASCII', () => {
  assert.deepEqual(
    checkAllowedDomains([
      'https://Login.Example.com',
      'https://login.example.com/',
      'https://login.example.com:443',
      'https://bücher.example',
      'https://example.com:8443',
    ]),
    {
      ok: true,
      origins: [
        'https://login.example.com',
        'https://xn--bcher-kva.example',
        'https://example.com:8443',
      ],
    },
  )
})

test('refuses an empty list, more than 10 origins and anything not a list of strings', () => {
  assert.deepEqual(checkAllowedDomains([]), { ok: false, code: 'count' })
  const eleven = Array.from({ length: 11 }, (_, i) => `https://s${String(i)}.example.com`)

  assert.deepEqual(checkAllowedDomains(eleven), { ok: false, code: 'count' })
  assert.deepEqual(checkAllowedDomains('https://example.com'), { ok: false, code: 'count' })
  assert.deepEqual(checkAllowedDomains([42]), { ok: false, code: 'invalid_origin', index: 0 })
})

test('refuses paths, queries, fragments, user info, wildcards, IPs, loopback and http', () => {
  const refused = [
    'http://example.com',
    'example.com',
    'https://example.com/login',
    'https://example.com/?a=1',
    'https://example.com/#x',
    'https://user@example.com',
    'https://user:pw@example.com',
    'https://*.example.com',
    'https://example.com.',
    'https://.example.com',
    'https://exa mple.com',
    'https://example.com\\',
    'https://127.0.0.1',
    'https://10.0.0.1',
    'https://[::1]',
    'https://0x7f.1',
    'https://localhost',
    'https://app.localhost',
    'https://intranet',
    'https://example.com:0',
    'https://example.com:65536',
    'https://example.com:080',
    ' https://example.com',
    'https://example.com\n',
  ]

  for (const [index, input] of refused.entries())
    assert.deepEqual(
      checkAllowedDomains(['https://ok.example.com', input]),
      { ok: false, code: 'invalid_origin', index: 1 },
      `${String(index)}: ${JSON.stringify(input)}`,
    )
})

test('a page matches only by its whole https origin', () => {
  const origins = ['https://login.example.com', 'https://example.com:8443']

  assert.equal(originAllowed('https://login.example.com/2fa?x=1', origins), true)
  assert.equal(originAllowed('https://example.com:8443/', origins), true)
  for (const url of [
    'https://example.com/',
    'https://www.login.example.com/',
    'https://login.example.com.evil.test/',
    'https://login.example.co/',
    'https://login.example.com:8443/',
    'https://example.com/',
    'http://login.example.com/',
    'https://login.example.com@evil.test/',
    'not a url',
    'about:blank',
  ])
    assert.equal(originAllowed(url, origins), false, url)
})
