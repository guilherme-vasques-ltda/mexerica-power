import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'

import { fetchIconLink, isPublicAddress, publicLookup } from './icon-link.ts'

import type { OpenLink } from './icon-link.ts'
import type { LookupAddress } from 'node:dns'
import type { IncomingMessage } from 'node:http'

/* eslint-disable sonarjs/no-hardcoded-ip -- address classification fixtures; nothing is dialled */

function answer(status: number, headers: Record<string, string>, body: Uint8Array | string = '') {
  const res = Readable.from([typeof body === 'string' ? Buffer.from(body) : body]) as Readable &
    Partial<IncomingMessage>

  res.statusCode = status
  res.headers = headers

  return res as IncomingMessage
}

/** A transport that answers each dialled URL from a table and records what was dialled. */
function transport(table: Record<string, () => IncomingMessage>) {
  const dialled: string[] = []
  const open: OpenLink = async (url) => {
    dialled.push(url.toString())
    const reply = table[url.toString()]

    if (!reply) throw new Error(`unexpected ${url.toString()}`)

    return reply()
  }

  return { open, dialled }
}

test('only public addresses pass', () => {
  for (const address of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(isPublicAddress(address), true, address)
  }
  for (const address of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    'not-an-ip',
  ]) {
    assert.equal(isPublicAddress(address), false, address)
  }
})

function resolver(addresses: LookupAddress[]) {
  return (_host: string, _options: { all: true }, cb: (e: null, a: LookupAddress[]) => void) =>
    cb(null, addresses)
}

function lookupResult(addresses: LookupAddress[], all: boolean) {
  return new Promise<{ error: Error | null; address: unknown }>((resolve) =>
    publicLookup(resolver(addresses))('icons.example.com', { all }, (error, address) =>
      resolve({ error, address }),
    ),
  )
}

test('the socket lookup refuses a host that resolves to any non-public address', async () => {
  const privateOne = await lookupResult(
    [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ],
    false,
  )

  assert.match(String(privateOne.error), /icon_link_private/)
  assert.match(
    String((await lookupResult([{ address: 'fd12::1', family: 6 }], true)).error),
    /icon_link_private/,
  )
  assert.match(String((await lookupResult([], false)).error), /icon_link_private/)
})

test('the socket lookup hands over only the checked public addresses', async () => {
  const one = await lookupResult([{ address: '93.184.216.34', family: 4 }], false)

  assert.equal(one.error, null)
  assert.equal(one.address, '93.184.216.34')
  const all = await lookupResult([{ address: '2606:4700::1', family: 6 }], true)

  assert.deepEqual(all.address, [{ address: '2606:4700::1', family: 6 }])
})

test('an https image comes back as a data URL of its own type', async () => {
  const { open } = transport({
    'https://icons.example.com/a.svg': () =>
      answer(200, { 'content-type': 'image/svg+xml; charset=utf-8' }, '<svg/>'),
  })

  assert.equal(
    await fetchIconLink('https://icons.example.com/a.svg', open),
    `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`,
  )
})

test('a link that is not https, signs in, or names a private IP is refused before dialling', async () => {
  const { open, dialled } = transport({})

  for (const link of [
    'http://icons.example.com/a.png',
    'https://user:pass@icons.example.com/a.png',
    'https://127.0.0.1/a.png',
    'https://169.254.169.254/latest',
    'https://[::1]/a.png',
    'https://[fd00::1]/a.png',
  ]) {
    await assert.rejects(fetchIconLink(link, open), /icon_link_(invalid|private)/, link)
  }
  assert.deepEqual(dialled, [])
})

test('redirects are followed by hand, each hop checked before it is dialled', async () => {
  const { open, dialled } = transport({
    'https://a.example.com/i': () => answer(302, { location: 'https://b.example.com/i' }),
    'https://b.example.com/i': () => answer(301, { location: '/final.png' }),
    'https://b.example.com/final.png': () => answer(200, { 'content-type': 'image/png' }, 'x'),
  })

  assert.equal(
    await fetchIconLink('https://a.example.com/i', open),
    `data:image/png;base64,${Buffer.from('x').toString('base64')}`,
  )
  assert.deepEqual(dialled, [
    'https://a.example.com/i',
    'https://b.example.com/i',
    'https://b.example.com/final.png',
  ])
})

test('a redirect to http, to a private IP or past three hops is refused without dialling it', async () => {
  for (const location of ['http://a.example.com/i', 'https://10.0.0.1/i', 'https://[fe80::1]/i']) {
    const { open, dialled } = transport({
      'https://a.example.com/i': () => answer(302, { location }),
    })

    await assert.rejects(fetchIconLink('https://a.example.com/i', open), /icon_link_/, location)
    assert.deepEqual(dialled, ['https://a.example.com/i'])
  }
  const loop = transport({
    'https://a.example.com/0': () => answer(302, { location: '/1' }),
    'https://a.example.com/1': () => answer(302, { location: '/2' }),
    'https://a.example.com/2': () => answer(302, { location: '/3' }),
    'https://a.example.com/3': () => answer(302, { location: '/4' }),
  })

  await assert.rejects(fetchIconLink('https://a.example.com/0', loop.open), /icon_link_unreachable/)
  assert.equal(loop.dialled.length, 4)
})

test('an answer that is not an image, fails or is too large is refused', async () => {
  const { open } = transport({
    'https://a.example.com/page': () => answer(200, { 'content-type': 'text/html' }, '<html>'),
    'https://a.example.com/gone': () => answer(404, { 'content-type': 'image/png' }),
    'https://a.example.com/big': () =>
      answer(200, { 'content-type': 'image/png' }, new Uint8Array(512 * 1024 + 1)),
  })

  await assert.rejects(fetchIconLink('https://a.example.com/page', open), /icon_link_not_image/)
  await assert.rejects(fetchIconLink('https://a.example.com/gone', open), /icon_link_unreachable/)
  await assert.rejects(fetchIconLink('https://a.example.com/big', open), /icon_link_too_large/)
})
