import assert from 'node:assert/strict'
import { test } from 'node:test'

import worker from './worker.mjs'

const base = 'https://download.invalid'
const artifact = 'desktop/releases/Mexerica-9.1.1-x64.exe.blockmap'
const recovery = 'desktop/recovery/current.json'
const announcements = ['desktop/releases/current.json', 'desktop/releases/epoch/2/current.json']
const bytes = Buffer.from('disposable bytes')

function fakeBucket(keys) {
  const object = {
    size: bytes.length,
    etag: 'digest',
    httpEtag: '"digest"',
    writeHttpMetadata: (headers) => headers.set('content-type', 'application/octet-stream'),
  }

  return {
    head: async (key) => (keys.includes(key) ? object : null),
    get: async (key, options) => {
      if (!keys.includes(key)) return null
      if (!options) return { ...object, body: bytes }
      const { offset, length } = options.range

      assert.equal(options.onlyIf.etagMatches, 'digest')

      return { ...object, body: bytes.subarray(offset, offset + length) }
    },
  }
}

const ask = (path, options) =>
  worker.fetch(new Request(`${base}/${path}`, options), {
    RELEASES: fakeBucket([artifact]),
    ANNOUNCEMENTS: fakeBucket(announcements),
    RECOVERY: fakeBucket([recovery]),
  })

test('only installers, the announcement and the exact recovery policy are readable', async () => {
  for (const path of [recovery, ...announcements]) {
    const response = await ask(path)

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('content-type'), 'application/json')
  }
  for (const path of [
    'desktop/stable/latest.yml',
    'rollback/2/9.1.1/backup.json',
    `${recovery}.bak`,
    'desktop/releases/unchecked.exe',
  ])
    assert.equal((await ask(path)).status, 404)
  assert.equal((await ask(recovery, { method: 'PUT' })).status, 405)
})

test('supports HEAD, full downloads and bounded single byte ranges', async () => {
  const head = await ask(artifact, { method: 'HEAD' })
  const whole = await ask(artifact)

  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-length'), String(bytes.length))
  assert.equal(await head.text(), '')
  assert.equal(await whole.text(), bytes.toString())
  const first = await ask(artifact, { headers: { range: 'bytes=0-0' } })

  assert.equal(first.status, 206)
  assert.equal(first.headers.get('content-range'), `bytes 0-0/${bytes.length}`)
  assert.equal(await first.text(), 'd')
  const suffix = await ask(artifact, { headers: { range: 'bytes=-2' } })

  assert.equal(suffix.status, 206)
  assert.equal(await suffix.text(), 'es')
  const outside = await ask(artifact, { headers: { range: 'bytes=999-' } })

  assert.equal(outside.status, 416)
  assert.equal(outside.headers.get('content-range'), `bytes */${bytes.length}`)
})
