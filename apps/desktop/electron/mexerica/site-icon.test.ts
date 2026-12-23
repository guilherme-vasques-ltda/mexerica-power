import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'

import { openHttps } from './icon-link.ts'
import { pageIcons, siteIcon } from './site-icon.ts'

import type { OpenLink } from './icon-link.ts'
import type { IncomingMessage } from 'node:http'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const ICO = Buffer.from([0, 0, 1, 0, 1, 0])
const data = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`

type Reply = { status?: number; type?: string; location?: string; body?: Uint8Array | string }

/** A transport that answers each address from a table, 404 otherwise, and records what was dialled. */
function site(table: Record<string, Reply>) {
  const dialled: string[] = []
  const open: OpenLink = async (url) => {
    dialled.push(url.toString())
    const { status = 200, type, location, body = '' } = table[url.toString()] ?? { status: 404 }
    const res = Readable.from([typeof body === 'string' ? Buffer.from(body) : body])

    return Object.assign(res, {
      statusCode: status,
      headers: { ...(type && { 'content-type': type }), ...(location && { location }) },
    }) as unknown as IncomingMessage
  }

  return { open, dialled }
}
const page = (head: string): Reply => ({
  type: 'text/html; charset=utf-8',
  body: `<html><head>${head}</head></html>`,
})

test('the icon the site names is read, and only the host is ever sent', async () => {
  const { open, dialled } = site({
    'https://mcp.example.com/': page('<link rel="icon" href="/i.png">'),
    'https://mcp.example.com/i.png': { type: 'image/png', body: PNG },
  })

  assert.equal(
    await siteIcon('https://mcp.example.com/secret-path/mcp?key=abc#x', open),
    data('image/png', PNG),
  )
  assert.deepEqual(dialled, ['https://mcp.example.com/', 'https://mcp.example.com/i.png'])
})

test('without an icon on its host, the registered domain and its favicon.ico are tried', async () => {
  const { open, dialled } = site({
    'https://example.com.br/': { status: 301, location: 'https://www.example.com.br/' },
    'https://www.example.com.br/': page('<title>Site</title>'),
    'https://example.com.br/favicon.ico': { type: 'text/plain', body: ICO },
  })

  assert.equal(await siteIcon('https://api.example.com.br/mcp', open), data('image/x-icon', ICO))
  assert.ok(dialled.every((url) => new URL(url).hostname.endsWith('example.com.br')))
})

test('nobody but the site is asked: icons and redirects elsewhere are refused', async () => {
  const { open, dialled } = site({
    'https://example.com/': page('<link rel="icon" href="https://cdn.other.net/i.png">'),
    'https://example.com/favicon.ico': { status: 302, location: 'https://tracker.net/i.ico' },
    'https://cdn.other.net/i.png': { type: 'image/png', body: PNG },
    'https://tracker.net/i.ico': { body: ICO },
  })

  assert.equal(await siteIcon('https://example.com/mcp', open), null)
  assert.deepEqual(dialled, ['https://example.com/', 'https://example.com/favicon.ico'])
})

test('two customers of one hosting service are different sites', async () => {
  const { open, dialled } = site({})

  await siteIcon('https://loja.vercel.app/mcp', open)
  assert.ok(dialled.length > 0)
  assert.ok(dialled.every((url) => new URL(url).hostname === 'loja.vercel.app'))
})

test('a private, plain http or unreadable address is never dialled', async () => {
  const { open, dialled } = site({})

  for (const address of [
    'http://example.com/mcp',
    'http://localhost:3000/mcp',
    'https://127.0.0.1/mcp',
    'https://192.168.0.10/mcp',
    'https://[::1]/mcp',
    'https://169.254.169.254/latest',
    'not an address',
  ])
    assert.equal(await siteIcon(address, open), null, address)
  assert.deepEqual(dialled, [])
})

test('a public name that resolves to a private address is refused by the socket', async () => {
  let asked = 0
  const open = openHttps('*/*', (_host, _options, callback) => {
    asked += 1
    callback(null, [{ address: [10, 0, 0, 5].join('.'), family: 4 }])
  })

  assert.equal(await siteIcon('https://intranet.example.com/mcp', open), null)
  assert.ok(asked > 0)
})

test('what is not an image, or is too large, is not shown', async () => {
  const { open } = site({
    'https://example.com/': page('<link rel="icon" href="/a.png"><link rel="icon" href="/b.png">'),
    'https://example.com/a.png': { type: 'image/png', body: '<html>login</html>' },
    'https://example.com/b.png': {
      type: 'image/png',
      body: Buffer.concat([PNG, Buffer.alloc(200 * 1024)]),
    },
  })

  assert.equal(await siteIcon('https://example.com/mcp', open), null)
})

test('page icons: the touch icon first, relative addresses resolved, other links left out', () => {
  const html =
    '<LINK REL="shortcut icon" HREF=/f.ico><link rel="stylesheet" href="/a.css">' +
    "<link href='img/t.png?a=1&amp;b=2' rel='apple-touch-icon'><link rel='mask-icon' href='/m.svg'>"

  assert.deepEqual(pageIcons(html, new URL('https://example.com/pt/')), [
    'https://example.com/pt/img/t.png?a=1&b=2',
    'https://example.com/f.ico',
  ])
  const started = performance.now()

  pageIcons('<link '.repeat(50_000), new URL('https://example.com/'))
  assert.ok(performance.now() - started < 500, 'a hostile page does not stall the app')
})
