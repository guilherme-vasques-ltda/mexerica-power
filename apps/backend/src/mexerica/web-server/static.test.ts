import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { pageFiles } from './static'

const root = mkdtempSync(join(tmpdir(), 'web-files-'))
const code = 'console.log(1)\n'.repeat(200)
let server: ReturnType<typeof Bun.serve>
let origin: string

beforeAll(() => {
  mkdirSync(join(root, 'web'))
  mkdirSync(join(root, 'app'))
  writeFileSync(join(root, 'web/index.html'), '<!doctype html><title>page</title>')
  writeFileSync(join(root, 'app/main-abc.js'), code)
  writeFileSync(join(root, 'app/main-abc.js.br'), brotliCompressSync(code))
  writeFileSync(join(root, 'app/main-abc.js.gz'), gzipSync(code))
  writeFileSync(join(tmpdir(), 'web-outside.txt'), 'outside')
  const files = pageFiles(root, {
    apiPublicUrl: 'https://api.example.test/base',
    storageOrigin: 'https://storage.example.test',
  })

  server = Bun.serve({ port: 0, fetch: (request) => files(request, new URL(request.url).pathname) })
  origin = `http://localhost:${String(server.port)}`
})

afterAll(async () => {
  await server.stop(true)
  rmSync(root, { recursive: true, force: true })
})

const get = (path: string, accept = 'identity') =>
  fetch(origin + path, { headers: { 'accept-encoding': accept }, decompress: false })

describe('the built page', () => {
  test('sends the policy and keeps the page out of caches', async () => {
    const answer = await get('/')
    const policy = answer.headers.get('content-security-policy')!

    expect(await answer.text()).toContain('<title>page')
    expect(answer.headers.get('cache-control')).toBe('no-store')
    for (const rule of [
      "script-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
    ])
      expect(policy).toContain(rule)
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
    expect(answer.headers.get('referrer-policy')).toBe('no-referrer')
    expect(answer.headers.get('strict-transport-security')).toBe('max-age=31536000')
  })

  test('takes pictures, video and audio from named origins only', async () => {
    const policy = (await get('/')).headers.get('content-security-policy')!.split('; ')

    expect(policy.find((rule) => rule.startsWith('img-src'))).toBe(
      "img-src 'self' data: blob: https://api.example.test https://storage.example.test " +
        'https://lh3.googleusercontent.com https://lh4.googleusercontent.com ' +
        'https://lh5.googleusercontent.com https://lh6.googleusercontent.com',
    )
    expect(policy.find((rule) => rule.startsWith('media-src'))).toBe(
      "media-src 'self' data: blob: https://storage.example.test",
    )
    for (const source of policy.flatMap((rule) => rule.split(' ').slice(1)))
      expect(source).not.toMatch(/^https?:$|\*/u)
  })

  test('answers a page address with the page', async () => {
    expect(await (await get('/teams/a/agent/b')).text()).toContain('<title>page')
  })

  test.each([
    '/passkey',
    '/passkey/x',
    '/.well-known/apple-app-site-association',
    '/.well-known/assetlinks.json',
    '/assets/main-abc.js',
    '/app/gone.js',
  ])('does not answer %s with the page', async (path) => {
    expect((await get(path)).status).toBe(404)
  })

  test('serves nothing outside the built files', async () => {
    for (const path of ['/../web-outside.txt', '/app/%2e%2e/%2e%2e/web-outside.txt', '/app%2f..'])
      expect(await (await get(path)).text()).not.toContain('outside')
  })

  test('hands out the ready copy the browser takes, without compressing', async () => {
    const br = await get('/app/main-abc.js', 'gzip, br')
    const gz = await get('/app/main-abc.js', 'gzip, br;q=0')
    const plain = await get('/app/main-abc.js')

    expect(br.headers.get('content-encoding')).toBe('br')
    expect(brotliDecompressSync(await br.arrayBuffer()).toString()).toBe(code)
    expect(gz.headers.get('content-encoding')).toBe('gzip')
    expect(gunzipSync(await gz.arrayBuffer()).toString()).toBe(code)
    expect(plain.headers.get('content-encoding')).toBeNull()
    expect(await plain.text()).toBe(code)
    for (const answer of [br, gz, plain]) {
      expect(answer.headers.get('vary')).toBe('Accept-Encoding')
      expect(answer.headers.get('cache-control')).toContain('immutable')
      expect(answer.headers.get('content-type')).toContain('javascript')
    }
  })

  test('the old app’s service worker is replaced by one that removes itself', async () => {
    const answer = await get('/sw.js')
    const script = await answer.text()

    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(script).toContain('caches.delete')
    expect(script).toContain('registration.unregister')
  })
})

test('the server does not start unless it is turned on', () => {
  const run = Bun.spawnSync(
    [process.execPath, 'run', join(import.meta.dir, '../../web-server.ts')],
    {
      env: { PATH: process.env.PATH ?? '' },
    },
  )

  expect(run.exitCode).toBe(1)
  expect(run.stderr.toString()).toContain('MEXERICA_WEB=true')
})
