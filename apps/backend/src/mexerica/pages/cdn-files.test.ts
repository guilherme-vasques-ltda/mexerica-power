import { expect, test } from 'bun:test'

import { PageTooLargeError } from '../../../../../packages/page-export/src/assemble.ts'

import { cdnFiles } from './cdn-files'

const FILE = 'https://cdn.jsdelivr.net/npm/a.js'

/** A network where each address answers as told; every request is recorded. */
function network(answers: Record<string, () => Response>) {
  const asked: { url: string; init: object }[] = []
  const files = cdnFiles(async (url, init) => {
    asked.push({ url, init })
    const answer = answers[url]

    if (!answer) throw new Error('unreachable')

    return answer()
  })

  return { files, asked: () => asked.map((item) => item.url), sent: () => asked }
}

const to = (location: string) => () => new Response(null, { status: 302, headers: { location } })
const js = () => new Response('ok', { headers: { 'content-type': 'text/javascript' } })

test('a file of an allowed CDN is read, and nothing of ours goes with the request', async () => {
  const { files, sent } = network({ [FILE]: js })
  const asset = await files(FILE)

  expect(new TextDecoder().decode(asset!.bytes)).toBe('ok')
  expect(asset!.contentType).toBe('text/javascript')
  expect(Object.keys(sent()[0]!.init)).toEqual(['signal'])
})

test('any other address is never asked', async () => {
  const { files, asked } = network({})

  for (const url of [
    'http://cdn.jsdelivr.net/npm/a.js',
    'https://cdn.jsdelivr.net:8443/npm/a.js',
    'https://user:pass@cdn.jsdelivr.net/npm/a.js',
    'https://cdn.jsdelivr.net.example.test/a.js',
    'https://cdn.jsdelivr.net@example.test/a.js',
    'https://example.test/a.js',
    'http://localhost:3000/',
    'http://127.0.0.1/',
    'https://10.0.0.1/a.js',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/a.js',
    'https://2130706433/a.js',
    'file:///etc/passwd',
    'not an address',
  ])
    expect(await files(url)).toBeNull()
  expect(asked()).toEqual([])
})

test('a redirect is followed only inside the list, and not forever', async () => {
  const { files, asked } = network({
    'https://unpkg.com/a': to('/a@1/index.js'),
    'https://unpkg.com/a@1/index.js': js,
    'https://unpkg.com/inside': to('http://169.254.169.254/latest'),
    'https://unpkg.com/plain': to('http://unpkg.com/a@1/index.js'),
    'https://unpkg.com/other': to('//example.test/a.js'),
    'https://unpkg.com/loop': to('/loop'),
  })

  expect(await files('https://unpkg.com/a')).not.toBeNull()
  for (const name of ['inside', 'plain', 'other', 'loop'])
    expect(await files(`https://unpkg.com/${name}`)).toBeNull()
  expect(new Set(asked().map((url) => new URL(url).origin))).toEqual(new Set(['https://unpkg.com']))
  expect(asked().filter((url) => url.endsWith('/loop'))).toHaveLength(5)
})

test('a failure is a missing file; too much to download is a page too large', async () => {
  const big = () => new Response(new Uint8Array(1_200_000))
  const { files } = network({
    [FILE]: () => new Response('no', { status: 404 }),
    'https://unpkg.com/packed': () =>
      new Response('x', { headers: { 'content-encoding': 'gzip' } }),
    'https://unpkg.com/1': big,
    'https://unpkg.com/2': big,
  })

  expect(await files(FILE)).toBeNull()
  expect(await files('https://unpkg.com/packed')).toBeNull()
  expect(await files('https://unpkg.com/down')).toBeNull()
  expect((await files('https://unpkg.com/1'))?.bytes.byteLength).toBe(1_200_000)
  await expect(files('https://unpkg.com/2')).rejects.toBeInstanceOf(PageTooLargeError)
})

test('one page asks for a limited number of files', async () => {
  const names = Array.from({ length: 80 }, (_, n) => `https://unpkg.com/${String(n)}`)
  const { files, asked } = network(Object.fromEntries(names.map((name) => [name, js])))

  await Promise.all(names.map((name) => files(name)))
  expect(asked()).toHaveLength(60)
})
