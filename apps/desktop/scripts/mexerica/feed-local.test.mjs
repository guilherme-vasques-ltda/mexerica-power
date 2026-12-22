import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { byteRange, feedHandler } from './feed-local.mjs'

const root = mkdtempSync(join(tmpdir(), 'feed-local-'))
const site = join(root, 'site')

mkdirSync(site)
writeFileSync(join(site, 'latest.yml'), 'version: 1.2.3\n')
writeFileSync(join(root, 'fora.txt'), 'outside')
const log = []
const server = createServer(feedHandler(site, (line) => log.push(line)))

await new Promise((done) => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${server.address().port}`

after(() => {
  server.close()
  rmSync(root, { recursive: true, force: true })
})

test('a feed file is served under the path of the download site, cache-busting query included', async () => {
  const response = await fetch(`${base}/desktop/stable/latest.yml?noCache=1`)

  assert.equal(response.status, 200)
  assert.equal(await response.text(), 'version: 1.2.3\n')
  assert.deepEqual(log, ['200 GET /desktop/stable/latest.yml'])
})

test('a byte range is answered with only those bytes', async () => {
  const response = await fetch(`${base}/desktop/stable/latest.yml`, {
    headers: { range: 'bytes=9-13' },
  })

  assert.equal(response.status, 206)
  assert.equal(response.headers.get('content-range'), 'bytes 9-13/15')
  assert.equal(await response.text(), '1.2.3')
})

test('a missing file, another path, another method and a way out of the folder are refused', async () => {
  for (const path of [
    '/desktop/stable/latest-mac.yml',
    '/latest.yml',
    '/desktop/stable/',
    '/desktop/stable/..%2Ffora.txt',
    '/desktop/stable/%2e%2e/fora.txt',
  ])
    assert.equal((await fetch(base + path)).status, 404, path)
  assert.equal((await fetch(`${base}/desktop/stable/latest.yml`, { method: 'POST' })).status, 404)
})

test('a range list or a range past the end sends the whole file, as the updater falls back to', () => {
  assert.equal(byteRange('bytes=0-1, 4-5', 15), null)
  assert.equal(byteRange('bytes=20-30', 15), null)
  assert.equal(byteRange(undefined, 15), null)
  assert.deepEqual(byteRange('bytes=10-', 15), { start: 10, end: 14 })
  assert.deepEqual(byteRange('bytes=10-99', 15), { start: 10, end: 14 })
})
