import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { cliPlan, desktopPlan, newer, signedRequest } from './publicar-downloads.mjs'

const sha512 = (bytes) => createHash('sha512').update(bytes).digest('base64')

function release(feed, files) {
  const dir = mkdtempSync(join(tmpdir(), 'publicar-'))

  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes)
  writeFileSync(join(dir, 'latest-mac.yml'), feed)

  return dir
}

const zip = Buffer.from('zip bytes')
const goodFeed = `version: 1.2.3
files:
  - url: Mexerica-1.2.3-arm64.zip
    sha512: ${sha512(zip)}
    size: ${zip.length}
path: Mexerica-1.2.3-arm64.zip
sha512: ${sha512(zip)}
`

test('a Desktop release uploads its files first and its feed last', () => {
  const dir = release(goodFeed, {
    'Mexerica-1.2.3-arm64.zip': zip,
    'Mexerica-1.2.3-arm64.zip.blockmap': 'map',
    'Mexerica-1.2.3-arm64.dmg': 'dmg',
  })
  const plan = desktopPlan(dir)

  assert.equal(plan.version, '1.2.3')
  assert.deepEqual(
    plan.files.map((f) => f.key),
    [
      'desktop/stable/Mexerica-1.2.3-arm64.zip',
      'desktop/stable/Mexerica-1.2.3-arm64.zip.blockmap',
      'desktop/stable/Mexerica-1.2.3-arm64.dmg',
    ],
  )
  assert.deepEqual(
    plan.feeds.map((f) => f.key),
    ['desktop/stable/latest-mac.yml'],
  )
})

test('a Desktop release whose file differs from its feed is refused', () => {
  const dir = release(goodFeed, { 'Mexerica-1.2.3-arm64.zip': 'other bytes' })

  assert.throws(() => desktopPlan(dir), /differs/u)
})

test('a Desktop feed naming a missing, foreign or unsafe file is refused', () => {
  assert.throws(() => desktopPlan(release(goodFeed, {})), /not in/u)
  assert.throws(
    () =>
      desktopPlan(release(goodFeed.replaceAll('Mexerica-1.2.3-arm64.zip', '../x-1.2.3.zip'), {})),
    /unexpected file/u,
  )
  assert.throws(
    () => desktopPlan(release(goodFeed.replace('version: 1.2.3', 'version: 1.2.3-beta'), {})),
    /X\.Y\.Z/u,
  )
})

test('a CLI release needs a matching checksum beside each archive', () => {
  const dir = mkdtempSync(join(tmpdir(), 'publicar-cli-'))
  const archive = Buffer.from('tar')

  writeFileSync(join(dir, 'nuphos-x86_64-unknown-linux-musl.tar.gz'), archive)
  writeFileSync(join(dir, 'install.sh'), '#!/bin/sh\n')
  assert.throws(() => cliPlan(dir, '0.36.3', join(dir, 'install.sh')), /no \.sha256/u)
  writeFileSync(
    join(dir, 'nuphos-x86_64-unknown-linux-musl.tar.gz.sha256'),
    `${createHash('sha256').update(archive).digest('hex')}  nuphos-x86_64-unknown-linux-musl.tar.gz\n`,
  )
  const plan = cliPlan(dir, '0.36.3', join(dir, 'install.sh'))

  assert.deepEqual(
    plan.files.map((f) => f.key),
    [
      'cli/v0.36.3/nuphos-x86_64-unknown-linux-musl.tar.gz',
      'cli/v0.36.3/nuphos-x86_64-unknown-linux-musl.tar.gz.sha256',
      'cli/v0.36.3/install.sh',
    ],
  )
  assert.deepEqual(
    plan.feeds.map((f) => f.key),
    ['cli/install.sh', 'cli/latest'],
  )
  assert.equal(String(plan.feeds[1].bytes), '0.36.3\n')
  assert.throws(() => cliPlan(dir, '0.36.3; rm', join(dir, 'install.sh')), /X\.Y\.Z/u)
  writeFileSync(join(dir, 'nuphos-x86_64-unknown-linux-musl.tar.gz.sha256'), 'deadbeef  x\n')
  assert.throws(() => cliPlan(dir, '0.36.3', join(dir, 'install.sh')), /does not match/u)
})

test('only a newer version replaces the published one', () => {
  assert.equal(newer('0.153.2', '0.153.1'), true)
  assert.equal(newer('0.153.1', '0.153.1'), false)
  assert.equal(newer('0.99.0', '0.153.1'), false)
})

test('requests to R2 are signed for the bucket with the body hash', () => {
  const env = {
    R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    R2_DOWNLOADS_ACCESS_KEY_ID: 'id',
    R2_DOWNLOADS_SECRET_ACCESS_KEY: 'secret',
  }
  const bytes = Buffer.from('hello')
  const now = new Date('2026-12-05T12:00:00Z')
  const a = signedRequest({ method: 'PUT', key: 'cli/latest', bytes, env, now })
  const b = signedRequest({
    method: 'PUT',
    key: 'cli/latest',
    bytes: Buffer.from('other'),
    env,
    now,
  })

  assert.equal(
    a.url,
    'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/mexerica-power-downloads/cli/latest',
  )
  assert.equal(
    a.init.headers['x-amz-content-sha256'],
    createHash('sha256').update(bytes).digest('hex'),
  )
  assert.match(
    a.init.headers.authorization,
    /^AWS4-HMAC-SHA256 Credential=id\/20261205\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/u,
  )
  assert.notEqual(a.init.headers.authorization, b.init.headers.authorization)
  assert.throws(
    () => signedRequest({ method: 'HEAD', key: 'x', env: { ...env, R2_ACCOUNT_ID: 'x.example' } }),
    /32-character/u,
  )
})
