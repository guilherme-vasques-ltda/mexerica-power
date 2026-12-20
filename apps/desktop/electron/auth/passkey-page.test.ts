import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { passkeyPageUrl, readPasskeyAnswer } from './passkey-ceremony.ts'
import {
  LANGUAGES,
  copyFor,
  credentialToJson,
  parseRequest,
  pickLanguage,
  returnUrl,
  start,
  toBrowserOptions,
} from './passkey-page/passkey.mjs'

const dir = join(import.meta.dirname, 'passkey-page')
const STATE = 'abcdefghijklmnop1234567890'
const b64 = (value: string) => Buffer.from(value).toString('base64url')
const options = {
  challenge: b64('challenge'),
  rp: { id: 'mexerica.app', name: 'Mexerica' },
  user: { id: b64('user-1'), name: 'a@b.c', displayName: 'a@b.c' },
}

function hashFor(overrides: Record<string, string> = {}) {
  const base = {
    mode: 'create',
    options: b64(JSON.stringify(options)),
    redirect: 'http://127.0.0.1:51234/callback',
    state: STATE,
  }

  return `#${new URLSearchParams({ ...base, ...overrides }).toString()}`
}

test('the page reads exactly what the desktop app builds', () => {
  const url = new URL(
    passkeyPageUrl('https://web.mexerica.app', { mode: 'get', options, port: 51234, state: STATE }),
  )
  const request = parseRequest(url.hash)

  assert.equal(request?.mode, 'get')
  assert.equal(request?.redirect, 'http://127.0.0.1:51234/callback')
  assert.equal(request?.state, STATE)
  assert.deepEqual(request?.options, options)
})

test('it refuses a return address that is not the app’s own loopback listener', () => {
  for (const redirect of [
    'http://evil.example/callback',
    'https://127.0.0.1:51234/callback',
    'http://127.0.0.1:51234/other',
    'http://127.0.0.1/callback',
    'http://127.0.0.1:80/callback',
    'http://127.0.0.1:99999/callback',
    'http://127.0.0.1:51234@evil.example/callback',
    'http://127.0.0.1:51234/callback?x=1',
    'http://localhost:51234/callback',
    'http://[::1]:51234/callback',
    '',
  ]) {
    assert.equal(parseRequest(hashFor({ redirect })), null, redirect)
  }
})

test('it refuses a request without a usable mode, state, or options', () => {
  assert.equal(parseRequest(hashFor({ mode: 'delete' })), null)
  assert.equal(parseRequest(hashFor({ state: 'short' })), null)
  assert.equal(parseRequest(hashFor({ state: `${STATE}!` })), null)
  assert.equal(parseRequest(hashFor({ options: '' })), null)
  assert.equal(parseRequest(hashFor({ options: b64('not json') })), null)
  assert.equal(parseRequest(hashFor({ options: b64(JSON.stringify({ rp: {} })) })), null)
  assert.equal(parseRequest(''), null)
})

test('the answer goes back in the shape the desktop app reads', () => {
  const request = parseRequest(hashFor())!
  const back = new URL(returnUrl(request, { id: 'cred', type: 'public-key' }))

  assert.equal(back.origin, 'http://127.0.0.1:51234')
  assert.equal(back.pathname, '/callback')
  assert.equal(back.searchParams.get('state'), STATE)
  assert.deepEqual(readPasskeyAnswer(back.searchParams.get('credential')), {
    id: 'cred',
    type: 'public-key',
  })
  const cancelled = new URL(returnUrl(request, null))

  assert.equal(cancelled.searchParams.get('state'), STATE)
  assert.equal(cancelled.searchParams.has('credential'), false)
  assert.throws(
    () => readPasskeyAnswer(cancelled.searchParams.get('credential')),
    /passkey_cancelled/,
  )
})

test('binary fields in the server options reach the browser as bytes', () => {
  const create = toBrowserOptions('create', {
    challenge: b64('abc'),
    user: { id: b64('user-1'), name: 'a@b.c' },
    excludeCredentials: [{ id: b64('old'), type: 'public-key' }],
  })

  assert.equal(Buffer.from(create.challenge).toString(), 'abc')
  assert.equal(Buffer.from(create.user.id).toString(), 'user-1')
  assert.equal(Buffer.from(create.excludeCredentials[0].id).toString(), 'old')
  const get = toBrowserOptions('get', {
    challenge: b64('abc'),
    allowCredentials: [{ id: b64('k') }],
  })

  assert.equal(Buffer.from(get.allowCredentials[0].id).toString(), 'k')
  assert.deepEqual(toBrowserOptions('get', { challenge: b64('abc') }).allowCredentials, [])
})

test('a browser without toJSON still answers with base64url fields', () => {
  const bytes = (s: string) => new TextEncoder().encode(s).buffer
  const created = credentialToJson({
    id: 'id1',
    rawId: bytes('raw'),
    type: 'public-key',
    response: {
      clientDataJSON: bytes('cd'),
      attestationObject: bytes('att'),
      getTransports: () => ['internal'],
    },
  })

  assert.equal(created.rawId, b64('raw'))
  assert.equal(created.response.attestationObject, b64('att'))
  assert.deepEqual(created.response.transports, ['internal'])
  const got = credentialToJson({
    id: 'id1',
    rawId: bytes('raw'),
    type: 'public-key',
    response: {
      clientDataJSON: bytes('cd'),
      authenticatorData: bytes('ad'),
      signature: bytes('sg'),
      userHandle: bytes('uh'),
    },
  })

  assert.equal(got.response.signature, b64('sg'))
  assert.equal(got.response.userHandle, b64('uh'))
  assert.equal(credentialToJson({ toJSON: () => ({ id: 'native' }) }).id, 'native')
})

test('every language the apps ship has the page text', () => {
  assert.equal(LANGUAGES.length, 21)
  for (const language of LANGUAGES) {
    for (const value of Object.values(copyFor(language))) assert.ok(value.length > 0, language)
  }
  assert.equal(pickLanguage('pt-PT'), 'pt-PT')
  assert.equal(pickLanguage('pt'), 'pt-BR')
  assert.equal(pickLanguage('es-AR'), 'es-AR')
  assert.equal(pickLanguage('es-MX'), 'es')
  assert.equal(pickLanguage('ur-PK'), 'ur')
  assert.equal(pickLanguage('zh-TW'), 'zh-Hant')
  assert.equal(pickLanguage('zh-CN'), 'zh-Hans')
  assert.equal(pickLanguage('de-DE'), 'de')
  assert.equal(pickLanguage('sv-SE'), 'en')
  assert.equal(copyFor('pt-BR').go, 'Continuar')
})

function fakePage(hash: string, credentials: unknown) {
  const nodes: Record<string, any> = {}
  const element = () => ({
    textContent: '',
    hidden: false,
    disabled: false,
    listeners: {} as Record<string, () => Promise<void>>,
    addEventListener(name: string, fn: () => Promise<void>) {
      this.listeners[name] = fn
    },
  })

  for (const id of ['title', 'text', 'go']) nodes[id] = element()
  const assigned: string[] = []
  const win: any = {
    navigator: { language: 'pt-BR', credentials },
    PublicKeyCredential: credentials ? {} : undefined,
    location: { hash, pathname: '/passkey', assign: (to: string) => assigned.push(to) },
    history: {
      replaceState: () => {
        win.location.hash = ''
      },
    },
  }

  win.top = win

  return {
    doc: { documentElement: { lang: '' }, getElementById: (id: string) => nodes[id] },
    win,
    nodes,
    assigned,
  }
}

test('on the page: a refused browser step sends only the state back, nothing is kept', async () => {
  const page = fakePage(hashFor(), {
    create: async () => {
      throw new Error('NotAllowedError')
    },
  })

  start(page.doc, page.win)
  assert.equal(page.win.location.hash, '')
  assert.equal(page.nodes.text.textContent, copyFor('pt-BR').ask)
  await page.nodes.go.listeners.click()
  assert.equal(page.assigned.length, 1)
  assert.equal(new URL(page.assigned[0]).searchParams.has('credential'), false)
  assert.equal(new URL(page.assigned[0]).searchParams.get('state'), STATE)
})

test('on the page: a good answer goes back to the app, and a bad link goes nowhere', async () => {
  const ok = fakePage(hashFor(), { create: async () => ({ toJSON: () => ({ id: 'cred' }) }) })

  start(ok.doc, ok.win)
  await ok.nodes.go.listeners.click()
  assert.deepEqual(readPasskeyAnswer(new URL(ok.assigned[0]).searchParams.get('credential')), {
    id: 'cred',
  })
  const bad = fakePage(hashFor({ redirect: 'http://evil.example/callback' }), {})

  start(bad.doc, bad.win)
  assert.equal(bad.nodes.text.textContent, copyFor('pt-BR').invalid)
  assert.equal(bad.nodes.go.hidden, false)
  assert.equal(bad.nodes.go.textContent, '')
  assert.deepEqual(bad.assigned, [])
})

test('the page ships no inline script or style, and a closed content policy', () => {
  const html = readFileSync(join(dir, 'index.html'), 'utf8')
  const headers = readFileSync(join(dir, '_headers'), 'utf8')

  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/)
  assert.doesNotMatch(html, /<style|style=|onclick=/i)
  for (const line of headers.split('\n').filter((l) => l.includes('Content-Security-Policy'))) {
    assert.match(line, /default-src 'none'/)
    assert.match(line, /script-src 'self'/)
    assert.match(line, /connect-src 'none'/)
    assert.match(line, /frame-ancestors 'none'/)
    assert.doesNotMatch(line, /unsafe-/)
  }
  assert.match(headers, /Referrer-Policy: no-referrer/)
})
