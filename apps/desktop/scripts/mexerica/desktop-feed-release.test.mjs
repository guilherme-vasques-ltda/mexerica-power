// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'

import { verifiedFeed } from '../../electron/mexerica/signed-update-feed.ts'
import { makeReceipt, promoteDesktopFeeds, signDesktopFeeds } from './desktop-feed-release.mjs'

const prefix = 'desktop/stable/'
const feeds = ['latest-mac.yml', 'latest.yml', 'latest-linux.yml']
const sha512 = (bytes) => createHash('sha512').update(bytes).digest('base64')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const cut = {
  source: '1'.repeat(40),
  workflow: '2'.repeat(40),
  version: '9.16.24',
  run: '821',
  attempt: '2',
  artifact: '852',
  artifactDigest: '3'.repeat(64),
}

function fixture(t, version = cut.version) {
  const packageDir = mkdtempSync(join(tmpdir(), 'mexerica-feeds-'))

  t.after(() => rmSync(packageDir, { recursive: true, force: true }))
  const files = [
    ['arm64.zip', 'arm64.dmg', 'x64.zip', 'x64.dmg'],
    ['x64.exe'],
    ['x86_64.AppImage', 'amd64.deb'],
  ]

  for (const [index, suffixes] of files.entries()) {
    const entries = suffixes.map((suffix) => {
      const name = `Mexerica-${version}-${suffix}`
      const body = Buffer.from(`disposable bytes: ${name}\n`)

      writeFileSync(join(packageDir, name), body)
      if (/\.(zip|exe)$/u.test(suffix))
        writeFileSync(
          join(packageDir, `${name}.blockmap`),
          gzipSync(JSON.stringify({ files: [{ sizes: [body.length] }] })),
        )

      return { name, hash: sha512(body), size: body.length, suffix }
    })
    const rows = entries.flatMap(({ name, hash, size, suffix }) => [
      `  - url: ${name}`,
      `    sha512: ${hash}`,
      `    size: ${size}`,
      ...(suffix.endsWith('.AppImage') ? ['    blockMapSize: 16'] : []),
    ])

    writeFileSync(
      join(packageDir, feeds[index]),
      [
        `version: ${version}`,
        'files:',
        ...rows,
        `path: ${entries[0].name}`,
        `sha512: ${entries[0].hash}`,
        '',
      ].join('\n'),
    )
  }

  return packageDir
}

async function signing(t, fixtureCut = cut, key = generateKeyPairSync('ed25519')) {
  const dir = fixture(t, fixtureCut.version)
  const trust = Buffer.from(key.publicKey.export({ format: 'jwk' }).x, 'base64url').toString(
    'base64',
  )
  const { receipt, sha256: approvedDigest } = await makeReceipt(dir, fixtureCut)
  const approval = { cut: fixtureCut, sha256: approvedDigest }
  const pairs = await signDesktopFeeds(dir, receipt, approval, key.privateKey, trust)

  return { dir, key, trust, receipt, approval, pairs }
}

test('the published updater format accepts all three disposable pairs, never under default trust', async (t) => {
  const { pairs, trust, dir, key } = await signing(t)
  const request = async (url) => pairs.get(url.pathname.split('/').pop())?.toString('utf8') ?? null
  let highest
  const options = {
    publicKey: trust,
    highest: {
      read: () => highest,
      write: (value) => {
        highest = value
      },
    },
  }

  for (const feed of feeds) {
    const url = new URL(`https://release.invalid/${prefix}${feed}`)

    assert.equal(await verifiedFeed(request, url, options), readFileSync(join(dir, feed), 'utf8'))
    await assert.rejects(verifiedFeed(request, url), /is not signed/u)
  }
  assert.equal(highest, cut.version)
  const mac = new URL(`https://release.invalid/${prefix}latest-mac.yml`)

  pairs.set('latest-mac.yml.sig', pairs.get('latest.yml.sig'))
  await assert.rejects(verifiedFeed(request, mac, options), /is not signed/u)
  pairs.delete('latest-mac.yml.sig')
  await assert.rejects(verifiedFeed(request, mac, options), /is not signed/u)
  const previous = await signing(t, { ...cut, version: '9.16.23' }, key)

  for (const [name, bytes] of previous.pairs) pairs.set(name, bytes)
  await assert.rejects(verifiedFeed(request, mac, options), /older than/u)
})

test('the approved digest, run attempt, artifact, file bytes and trusted key all bind signing', async (t) => {
  const { dir, key, trust, receipt, approval } = await signing(t)
  const sign = (options, privateKey = key.privateKey, bytes = receipt) =>
    signDesktopFeeds(dir, bytes, options, privateKey, trust)

  await assert.rejects(
    sign(approval, key.privateKey, Buffer.concat([receipt, Buffer.from(' ')])),
    /approved digest/u,
  )
  for (const claim of [
    { attempt: '3' },
    { artifact: '999' },
    { workflow: '4'.repeat(40) },
    { artifactDigest: '5'.repeat(64) },
  ]) {
    await assert.rejects(sign({ ...approval, cut: { ...cut, ...claim } }), /approved cut/u)
  }
  await assert.rejects(sign(approval, generateKeyPairSync('ed25519').privateKey), /trust root/u)
  await assert.rejects(signDesktopFeeds(dir, receipt, approval, key.privateKey), /trust root/u)
  writeFileSync(join(dir, `Mexerica-${cut.version}-x64.exe`), 'different installer')
  await assert.rejects(sign(approval), /release bytes/u)
})

test('inventory, duplicate entries, remote URLs, legacy path and blockmap mismatch stop the receipt', async (t) => {
  const dir = fixture(t)
  const path = join(dir, 'latest.yml')
  const original = readFileSync(path, 'utf8')

  for (const altered of [
    original.replace('url: Mexerica', 'url: https://unexpected.invalid/Mexerica'),
    original.replace(/^path:/mu, '  - url: Mexerica-9.16.24-x64.exe\npath:'),
    original.replace('path: Mexerica', 'path: https://unexpected.invalid/Mexerica'),
    original.replace(/^    size: .*/mu, '    size: 1'),
  ]) {
    writeFileSync(path, altered)
    await assert.rejects(makeReceipt(dir, cut), /entry|installer does not match|inconsistent feed/u)
  }
  writeFileSync(path, original)
  const manifest = join(dir, 'SHA256SUMS.txt')
  const checksums = readdirSync(dir)
    .map((name) => `${sha256(readFileSync(join(dir, name)))}  ${name}`)
    .join('\n')

  writeFileSync(manifest, `${checksums}\n`)
  await makeReceipt(dir, cut)
  writeFileSync(manifest, `${checksums}\n${checksums}\n`)
  await assert.rejects(makeReceipt(dir, cut), /manifest differs/u)
  rmSync(manifest)
  writeFileSync(join(dir, 'unlisted'), 'more')
  await assert.rejects(makeReceipt(dir, cut), /inventory/u)
  rmSync(join(dir, 'unlisted'))
  const exe = join(dir, `Mexerica-${cut.version}-x64.exe`)

  writeFileSync(`${exe}.blockmap`, gzipSync(JSON.stringify({ files: [{ sizes: [1] }] })))
  await assert.rejects(makeReceipt(dir, cut), /blockmap does not match/u)
  if (process.platform !== 'win32') {
    rmSync(exe)
    symlinkSync(path, exe)
    await assert.rejects(makeReceipt(dir, cut), { code: 'ELOOP' })
  }
})

async function promotion(t) {
  const next = await signing(t)
  const previous = await signing(t, { ...cut, version: '9.16.23' }, next.key)
  const objects = new Map()
  const history = []
  let sequence = 0
  let backup
  function seed(key, bytes) {
    const etag = `"test-${++sequence}"`

    objects.set(key, { bytes, etag, sha256: sha256(bytes), size: bytes.length })

    return etag
  }
  for (const [name, bytes] of previous.pairs) seed(`${prefix}${name}`, bytes)
  for (const name of readdirSync(next.dir).filter((name) => !feeds.includes(name)))
    seed(`${prefix}${name}`, readFileSync(join(next.dir, name)))
  const store = {
    get: async (key) => objects.get(key),
    compareAndSwap: async (key, bytes, expected) => {
      assert.equal(objects.get(key)?.etag, expected, 'ETag conflict')
      history.push(key)

      return seed(key, bytes)
    },
  }
  const options = {
    ...next,
    store,
    saveBackup: async (version, snapshot) => {
      assert.equal(history.length, 0)
      assert.equal(version, '9.16.23')
      for (const [name, item] of snapshot) assert.deepEqual(item.bytes, previous.pairs.get(name))
      backup = snapshot
    },
  }

  return { next, previous, objects, history, seed, options, backedUp: () => backup?.size }
}

test('promotion uses pre-signed pairs and the validated backup before six conditional writes', async (t) => {
  const { options, history, objects, backedUp, next } = await promotion(t)

  await promoteDesktopFeeds(options)
  assert.equal(backedUp(), 6)
  assert.equal(history.length, 6)
  for (const [name, bytes] of next.pairs)
    assert.deepEqual(objects.get(`${prefix}${name}`).bytes, bytes)
  await assert.rejects(promoteDesktopFeeds(options), /not newer/u)
})

test('promotion fails closed before writing with a missing pair, modified feed, missing installer or unusable backup', async (t) => {
  const { options, history, objects, seed, next } = await promotion(t)
  const feed = 'latest-mac.yml'
  const pairs = new Map(next.pairs)

  pairs.delete(`${feed}.sig`)
  await assert.rejects(promoteDesktopFeeds({ ...options, pairs }), /exactly three/u)
  pairs.set(`${feed}.sig`, next.pairs.get(`${feed}.sig`))
  pairs.set(feed, Buffer.concat([next.pairs.get(feed), Buffer.from('\n')]))
  await assert.rejects(promoteDesktopFeeds({ ...options, pairs }), /invalid feed signature/u)
  const installer = `${prefix}Mexerica-${cut.version}-x64.exe`

  objects.delete(installer)
  await assert.rejects(promoteDesktopFeeds(options), /versioned object/u)
  seed(installer, readFileSync(join(next.dir, installer.slice(prefix.length))))
  await assert.rejects(
    promoteDesktopFeeds({
      ...options,
      saveBackup: async () => {
        throw new Error('backup refused')
      },
    }),
    /backup refused/u,
  )
  assert.equal(history.length, 0)
})

test('an interrupted promotion restores owned writes without clobbering a concurrent edit', async (t) => {
  const { options, history, objects, previous, seed } = await promotion(t)
  const external = `${prefix}latest.yml`
  const edit = Buffer.from('concurrent edit')
  const write = options.store.compareAndSwap

  options.store.compareAndSwap = async (key, bytes, etag) => {
    if (history.length === 2 && key === external) seed(key, edit)

    return write(key, bytes, etag)
  }
  await assert.rejects(promoteDesktopFeeds(options), /ETag conflict/u)
  assert.equal(history.length, 4)
  for (const [name, bytes] of previous.pairs) {
    const key = `${prefix}${name}`

    assert.deepEqual(objects.get(key).bytes, key === external ? edit : bytes)
  }
})
