import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'

import {
  AGENT_PLATFORMS,
  announcementState,
  backupFeeds,
  blockmapSize,
  bundleWhatsappBridge,
  checkMacSignature,
  CLI_TARGETS,
  cliPlan,
  desktopFilesPlan,
  desktopPlan,
  newer,
  put,
  readStored,
  refreshFeed,
  signedRequest,
  whatsappBridgePin,
  whatsappBridgePlan,
  withSignatures,
  writeBlockmap,
} from './publicar-downloads.mjs'
import { publicKeyOf, RELEASE_PUBLIC_KEY, signedMessage } from './release-signature.mjs'

const bun = spawnSync('bun', ['--version']).status === 0
const sshKeygen = spawnSync('ssh-keygen', ['-Y', 'verify']).status !== null
const sha512 = (bytes) => createHash('sha512').update(bytes).digest('base64')

function release(feed, files) {
  const dir = mkdtempSync(join(tmpdir(), 'publicar-'))

  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes)
  writeFileSync(join(dir, 'latest-mac.yml'), feed)

  return dir
}

/** A block map as electron-builder writes it, for a file of `size` bytes. */
const blockmapOf = (size) =>
  gzipSync(
    JSON.stringify({
      version: '2',
      files: [{ name: 'file', offset: 0, checksums: ['a', 'b'], sizes: [size - 1, 1] }],
    }),
  )

const zip = Buffer.from('zip bytes')
const zipMap = blockmapOf(zip.length)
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
    'Mexerica-1.2.3-arm64.zip.blockmap': zipMap,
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

test('a DMG goes up only with the Mac feed, where its app is checked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'publicar-win-'))
  const exe = Buffer.from('exe')

  writeFileSync(join(dir, 'Mexerica-1.2.3-x64.exe'), exe)
  writeFileSync(join(dir, 'Mexerica-1.2.3-x64.exe.blockmap'), blockmapOf(exe.length))
  writeFileSync(join(dir, 'Mexerica-1.2.3-arm64.dmg'), 'dmg')
  writeFileSync(
    join(dir, 'latest.yml'),
    `version: 1.2.3\nfiles:\n  - url: Mexerica-1.2.3-x64.exe\n    sha512: ${sha512(exe)}\n    size: ${exe.length}\n`,
  )

  assert.deepEqual(
    desktopPlan(dir).files.map((f) => f.key),
    ['desktop/stable/Mexerica-1.2.3-x64.exe', 'desktop/stable/Mexerica-1.2.3-x64.exe.blockmap'],
  )
})

test('a ZIP or EXE without its .blockmap, or with one built from other bytes, stops the publish', () => {
  assert.throws(
    () => desktopPlan(release(goodFeed, { 'Mexerica-1.2.3-arm64.zip': zip })),
    /Mexerica-1\.2\.3-arm64\.zip has no \.blockmap beside it.*publicar-downloads\.mjs blockmap/u,
  )
  assert.throws(
    () =>
      desktopPlan(
        release(goodFeed, {
          'Mexerica-1.2.3-arm64.zip': zip,
          'Mexerica-1.2.3-arm64.zip.blockmap': blockmapOf(zip.length + 7),
        }),
      ),
    /built from other bytes/u,
  )
  assert.throws(
    () =>
      desktopPlan(
        release(goodFeed, {
          'Mexerica-1.2.3-arm64.zip': zip,
          'Mexerica-1.2.3-arm64.zip.blockmap': 'map',
        }),
      ),
    /is not a block map/u,
  )
})

test('an AppImage goes up with its embedded block map and a .deb whole', () => {
  const dir = mkdtempSync(join(tmpdir(), 'publicar-linux-'))
  const image = Buffer.from('appimage')
  const deb = Buffer.from('deb')
  const feed = (blockMapSize) =>
    `version: 1.2.3\nfiles:\n  - url: Mexerica-1.2.3-x86_64.AppImage\n    sha512: ${sha512(image)}\n    size: ${image.length}\n${blockMapSize}  - url: Mexerica-1.2.3-amd64.deb\n    sha512: ${sha512(deb)}\n    size: ${deb.length}\n`

  writeFileSync(join(dir, 'Mexerica-1.2.3-x86_64.AppImage'), image)
  writeFileSync(join(dir, 'Mexerica-1.2.3-amd64.deb'), deb)
  writeFileSync(join(dir, 'latest-linux.yml'), feed('    blockMapSize: 1234\n'))
  assert.deepEqual(
    desktopPlan(dir).files.map((f) => f.key),
    ['desktop/stable/Mexerica-1.2.3-x86_64.AppImage', 'desktop/stable/Mexerica-1.2.3-amd64.deb'],
  )
  writeFileSync(join(dir, 'latest-linux.yml'), feed(''))
  assert.throws(() => desktopPlan(dir), /no embedded block map/u)
})

test('the blockmap command writes a block map that covers the whole installer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'publicar-blockmap-'))
  const file = join(dir, 'Mexerica-1.2.3-arm64.zip')
  const bytes = Buffer.alloc(300_000, 7)

  writeFileSync(file, bytes)
  await writeBlockmap(file)
  assert.equal(blockmapSize(readFileSync(`${file}.blockmap`)), bytes.length)
  writeFileSync(
    join(dir, 'latest-mac.yml'),
    goodFeed
      .replaceAll(sha512(zip), sha512(bytes))
      .replaceAll(`size: ${zip.length}`, `size: ${bytes.length}`),
  )
  assert.deepEqual(
    desktopPlan(dir).files.map((f) => f.key),
    ['desktop/stable/Mexerica-1.2.3-arm64.zip', 'desktop/stable/Mexerica-1.2.3-arm64.zip.blockmap'],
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

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** A local runtime archive whose `openab` has the ACP gateway's names, or a build without them. */
function runtimeArchive(dir, platform, openab = 'OPENAB_ACP_ENABLED acp_server') {
  const name = `nuphos-agent-${platform}.tar.gz`
  const staged = mkdtempSync(join(tmpdir(), 'publicar-runtime-'))

  writeFileSync(join(staged, 'openab'), openab)
  spawnSync('tar', ['-czf', join(dir, name), '-C', staged, '.'])
  rmSync(staged, { recursive: true, force: true })
  writeFileSync(join(dir, `${name}.sha256`), `${sha256(readFileSync(join(dir, name)))}  ${name}\n`)
}

function cliRelease(targets = CLI_TARGETS, platforms = AGENT_PLATFORMS) {
  const dir = mkdtempSync(join(tmpdir(), 'publicar-cli-'))

  writeFileSync(join(dir, 'install.sh'), '#!/bin/sh\n')
  for (const target of targets) {
    const name = `nuphos-${target}.tar.gz`

    writeFileSync(join(dir, name), target)
    writeFileSync(join(dir, `${name}.sha256`), `${sha256(target)}  ${name}\n`)
  }
  for (const platform of platforms) runtimeArchive(dir, platform)

  return dir
}

test('a CLI release needs all four archives, each with a matching checksum', () => {
  const dir = cliRelease()
  const plan = cliPlan(dir, '0.36.3', join(dir, 'install.sh'))
  const linux = 'nuphos-x86_64-unknown-linux-musl.tar.gz'

  // Four CLI archives and four local runtimes, each with its checksum, and the install script.
  assert.equal(plan.files.length, 17)
  assert.ok(plan.files.some((f) => f.key === `cli/v0.36.3/${linux}` && !f.signed))
  assert.ok(plan.files.some((f) => f.key === `cli/v0.36.3/${linux}.sha256` && f.signed))
  assert.ok(plan.files.some((f) => f.key === 'cli/v0.36.3/install.sh' && f.signed))
  assert.deepEqual(
    plan.feeds.map((f) => f.key),
    ['cli/latest', 'cli/install.sh'],
  )
  assert.equal(String(plan.feeds[0].bytes), '0.36.3\n')
  assert.throws(() => cliPlan(dir, '0.36.3; rm', join(dir, 'install.sh')), /X\.Y\.Z/u)
  const three = cliRelease(CLI_TARGETS.slice(1))

  assert.throws(
    () => cliPlan(three, '0.36.3', join(three, 'install.sh')),
    /missing archives for aarch64-apple-darwin/u,
  )
  rmSync(join(dir, `${linux}.sha256`))
  assert.throws(() => cliPlan(dir, '0.36.3', join(dir, 'install.sh')), /no \.sha256/u)
  writeFileSync(join(dir, `${linux}.sha256`), 'deadbeef  x\n')
  assert.throws(() => cliPlan(dir, '0.36.3', join(dir, 'install.sh')), /does not match/u)
})

test('the local runtime beside a CLI release goes up with its checksum signed for that version', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64')
  const dir = cliRelease()
  const runtime = 'nuphos-agent-linux-x64.tar.gz'
  const plan = withSignatures(cliPlan(dir, '0.39.1', join(dir, 'install.sh')), privateKey, raw)
  const file = (key) => plan.files.find((f) => f.key === key)
  // The name the CLI checks the signature for (apps/cli/src/agent.rs, runtime_checksum).
  const key = `cli/v0.39.1/${runtime}.sha256`

  assert.ok(file(`cli/v0.39.1/${runtime}`))
  assert.ok(
    verify(
      null,
      signedMessage(key, file(key).bytes),
      publicKeyOf(raw),
      Buffer.from(String(file(`${key}.sig`).bytes), 'base64'),
    ),
  )
  rmSync(dir, { recursive: true, force: true })
})

test('a CLI release needs every local runtime, each with an openab that has the ACP gateway', () => {
  const noLinux = cliRelease(CLI_TARGETS, AGENT_PLATFORMS.slice(0, 3))

  assert.throws(
    () => cliPlan(noLinux, '0.39.4', join(noLinux, 'install.sh')),
    /missing local runtimes for linux-x64/u,
  )
  const dir = cliRelease()

  // A default-features openab (no `acp`) exits with "no adapter configured" and starts no agent.
  runtimeArchive(dir, 'linux-x64', 'openab without the gateway')
  assert.throws(
    () => cliPlan(dir, '0.39.4', join(dir, 'install.sh')),
    /nuphos-agent-linux-x64\.tar\.gz: its openab has no ACP gateway/u,
  )
  rmSync(noLinux, { recursive: true, force: true })
  rmSync(dir, { recursive: true, force: true })
})

test('every file that announces a release goes up with its signatures', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64')
  const dir = cliRelease()
  const plan = withSignatures(cliPlan(dir, '0.36.3', join(dir, 'install.sh')), privateKey, raw)
  const keys = [...plan.files, ...plan.feeds].map((f) => f.key)

  for (const key of [
    'cli/latest',
    'cli/install.sh',
    'cli/v0.36.3/install.sh',
    'cli/v0.36.3/nuphos-aarch64-apple-darwin.tar.gz.sha256',
  ]) {
    const file = [...plan.files, ...plan.feeds].find((f) => f.key === key)
    const sig = [...plan.files, ...plan.feeds].find((f) => f.key === `${key}.sig`)

    assert.ok(keys.includes(`${key}.sshsig`), key)
    const message = signedMessage(key, file.bytes)

    assert.ok(
      verify(null, message, publicKeyOf(raw), Buffer.from(String(sig.bytes), 'base64')),
      key,
    )
    assert.ok(
      !verify(null, file.bytes, publicKeyOf(raw), Buffer.from(String(sig.bytes), 'base64')),
      `${key}: the signature must name the file it is for`,
    )
    if (sshKeygen) {
      const ssh = [...plan.files, ...plan.feeds].find((f) => f.key === `${key}.sshsig`)
      const work = mkdtempSync(join(tmpdir(), 'publicar-ssh-'))
      const blob = Buffer.concat(
        [Buffer.from('ssh-ed25519'), Buffer.from(raw, 'base64')].map((part) =>
          Buffer.concat([Buffer.from([0, 0, 0, part.length]), part]),
        ),
      )

      writeFileSync(
        join(work, 'allowed'),
        `mexerica-release ssh-ed25519 ${blob.toString('base64')}\n`,
      )
      writeFileSync(join(work, 'sshsig'), ssh.bytes)
      const checked = spawnSync(
        'ssh-keygen',
        [
          '-Y',
          'verify',
          '-f',
          join(work, 'allowed'),
          '-I',
          'mexerica-release',
          '-n',
          'mexerica-release',
          '-s',
          join(work, 'sshsig'),
        ],
        { input: message },
      )

      assert.equal(checked.status, 0, `${key}: ${checked.stderr}`)
    }
  }
  assert.ok(!keys.includes('cli/v0.36.3/nuphos-aarch64-apple-darwin.tar.gz.sig'))
  assert.deepEqual(
    plan.feeds.map((f) => f.key),
    [
      'cli/latest',
      'cli/latest.sig',
      'cli/latest.sshsig',
      'cli/install.sh',
      'cli/install.sh.sig',
      'cli/install.sh.sshsig',
    ],
  )
  const desktop = withSignatures(
    desktopPlan(
      release(goodFeed, {
        'Mexerica-1.2.3-arm64.zip': zip,
        'Mexerica-1.2.3-arm64.zip.blockmap': zipMap,
      }),
    ),
    privateKey,
    raw,
  )

  assert.deepEqual(
    desktop.feeds.map((f) => f.key),
    ['desktop/stable/latest-mac.yml', 'desktop/stable/latest-mac.yml.sig'],
  )
  assert.throws(
    () => withSignatures(cliPlan(dir, '0.36.3', join(dir, 'install.sh')), privateKey),
    /not the release key/u,
  )
  assert.equal(Buffer.from(RELEASE_PUBLIC_KEY, 'base64').length, 32)
})

/**
 * A fake bucket: what each key holds, and every request made to it. Like R2, a
 * GET that may be compressed answers with a weak ETag, which If-Match never matches.
 */
function bucket(objects) {
  const requests = []
  const send = (url, init) => {
    const key = decodeURIComponent(new URL(url).pathname.split('/').slice(2).join('/'))
    const now = objects[key]
    const headers = init.headers

    requests.push({ method: init.method, key, headers })
    if (init.method === 'GET' || init.method === 'HEAD') {
      if (!now) return Promise.resolve(new Response(null, { status: 404 }))

      return Promise.resolve(
        new Response(init.method === 'GET' ? now.body : null, {
          headers: {
            etag:
              init.method === 'GET' && headers['accept-encoding'] !== 'identity'
                ? `W/${now.etag}`
                : now.etag,
            'x-amz-meta-sha512': now.sha512 ?? '',
          },
        }),
      )
    }
    const free = headers['if-none-match'] === '*' && !now
    const same = headers['if-match'] !== undefined && now?.etag === headers['if-match']

    if (!free && !same) return Promise.resolve(new Response(null, { status: 412 }))
    objects[key] = {
      body: init.body,
      etag: `"${requests.length}"`,
      sha512: headers['x-amz-meta-sha512'],
    }

    return Promise.resolve(new Response(null))
  }

  return { objects, requests, send }
}

const env = {
  R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  R2_DOWNLOADS_ACCESS_KEY_ID: 'id',
  R2_DOWNLOADS_SECRET_ACCESS_KEY: 'secret',
}

test('a versioned file is written only where nothing is, and never replaced', async () => {
  Object.assign(process.env, env)
  const site = bucket({})
  const item = { key: 'cli/v1.0.0/install.sh', bytes: Buffer.from('a') }

  await put(item, 'immutable', null, site.send)
  assert.equal(site.requests[0].headers['if-none-match'], '*')
  // Sent again, as after a lost answer: the same bytes are already there.
  await put(item, 'immutable', null, site.send)
  await assert.rejects(
    put({ ...item, bytes: Buffer.from('b') }, 'immutable', null, site.send),
    /already published with other content/u,
  )
  assert.equal(String(site.objects[item.key].body), 'a')
})

test('an announcement is written only over the version checked, never an older one', async () => {
  Object.assign(process.env, env)
  const site = bucket({ 'cli/latest': { body: '1.0.0\n', etag: '"old"' } })
  const plan = { version: '1.1.0', feeds: [{ key: 'cli/latest', bytes: Buffer.from('1.1.0\n') }] }
  const etags = await announcementState(plan, site.send)

  assert.equal(etags.get('cli/latest'), '"old"')
  // Another publish puts out 1.2.0 meanwhile: the write of 1.1.0 is refused.
  site.objects['cli/latest'] = { body: '1.2.0\n', etag: '"other"' }
  await assert.rejects(
    put(plan.feeds[0], 'no-cache', etags.get('cli/latest'), site.send),
    /changed while publishing/u,
  )
  assert.equal(site.objects['cli/latest'].body, '1.2.0\n')
  assert.equal(site.requests.at(-2).headers['if-match'], '"old"')
  await assert.rejects(announcementState(plan, site.send), /1\.2\.0 is already published/u)
  await assert.rejects(announcementState({ ...plan, version: '1.2.0' }, site.send), /not newer/u)
  assert.equal(
    (await announcementState({ ...plan, version: '1.3.0' }, site.send)).get('cli/latest'),
    '"other"',
  )
})

test('an announcement over a compressible file is written over its strong ETag', async () => {
  Object.assign(process.env, env)
  const site = bucket({ 'cli/install.sh': { body: '#!/bin/sh\n', etag: '"old"' } })
  const feed = { key: 'cli/install.sh', bytes: Buffer.from('#!/bin/sh\necho new\n') }
  const etags = await announcementState({ version: '1.1.0', feeds: [feed] }, site.send)

  assert.equal(etags.get(feed.key), '"old"')
  await put(feed, 'no-cache', etags.get(feed.key), site.send)
  assert.equal(String(site.objects[feed.key].body), '#!/bin/sh\necho new\n')
})

test('a publish that stopped halfway may finish with the same announcement', async () => {
  Object.assign(process.env, env)
  const bytes = Buffer.from('1.1.0\n')
  const site = bucket({ 'cli/latest': { body: bytes, etag: '"half"' } })
  const plan = { version: '1.1.0', feeds: [{ key: 'cli/latest', bytes }] }

  assert.equal((await announcementState(plan, site.send)).get('cli/latest'), '"half"')
  await assert.rejects(
    announcementState(
      { ...plan, feeds: [{ key: 'cli/latest', bytes: Buffer.from('1.1.0 \n') }] },
      site.send,
    ),
    /not newer/u,
  )
})

test('a first announcement is written only where nothing is yet', async () => {
  Object.assign(process.env, env)
  const site = bucket({})
  const feed = { key: 'desktop/stable/latest-mac.yml', bytes: Buffer.from('version: 1.0.0\n') }
  const etags = await announcementState({ version: '1.0.0', feeds: [feed] }, site.send)

  assert.equal(etags.get(feed.key), null)
  site.objects[feed.key] = { body: 'version: 2.0.0\n', etag: '"x"' }
  await assert.rejects(put(feed, 'no-cache', null, site.send), /already published/u)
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

test('the WhatsApp bridge component is published under its pinned version', () => {
  const host = Buffer.from('// host')
  const license = Buffer.from('GPL text')
  const pin = {
    version: '0.1.0',
    hostSha256: createHash('sha256').update(host).digest('hex'),
    licenseSha256: createHash('sha256').update(license).digest('hex'),
  }
  const plan = whatsappBridgePlan(host, license, pin)

  assert.deepEqual(
    plan.files.map((file) => file.key),
    [
      'desktop/stable/whatsapp-bridge/0.1.0/host.mjs',
      'desktop/stable/whatsapp-bridge/0.1.0/LICENSE',
    ],
  )
  assert.deepEqual(
    plan.feeds.map((feed) => [feed.key, feed.signed]),
    [['desktop/stable/whatsapp-bridge/latest.json', true]],
  )
  assert.deepEqual(JSON.parse(plan.feeds[0].bytes.toString('utf8')), {
    version: '0.1.0',
    files: [
      { name: 'host.mjs', sha256: pin.hostSha256, size: host.length },
      { name: 'LICENSE', sha256: pin.licenseSha256, size: license.length },
    ],
  })
  assert.throws(() => whatsappBridgePlan(Buffer.from('// other'), license, pin), /pinned sha256/u)
  assert.throws(
    () => whatsappBridgePin('export const WHATSAPP_BRIDGE_VERSION = "0.1.0"\n'),
    /cannot read/u,
  )
})

test('a newer WhatsApp bridge is published under its own version, with the pin left alone', () => {
  const pin = { version: '0.1.0', hostSha256: '0'.repeat(64), licenseSha256: '0'.repeat(64) }
  const plan = whatsappBridgePlan(Buffer.from('// v2'), Buffer.from('GPL'), pin, '0.2.0')

  assert.equal(plan.version, '0.2.0')
  assert.equal(plan.files[0].key, 'desktop/stable/whatsapp-bridge/0.2.0/host.mjs')
  assert.equal(JSON.parse(plan.feeds[0].bytes.toString('utf8')).version, '0.2.0')
  assert.throws(() => whatsappBridgePlan(Buffer.from(''), Buffer.from(''), pin, '0.2'), /X\.Y\.Z/u)
})

test('the WhatsApp bridge is built to the same bytes from any folder', { skip: !bun }, () => {
  const build = (prefix) => {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    const out = join(dir, 'host.mjs')

    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'src/worker.cjs'), "exports.at = __dirname + '/worker.js'\n")
    writeFileSync(
      join(dir, 'src/host-index.ts'),
      "import worker from './worker.cjs'\nconsole.log(worker.at)\n",
    )
    bundleWhatsappBridge(dir, out)

    return readFileSync(out, 'utf8')
  }
  const built = build('bridge-a-')

  assert.equal(build('bridge-longer-name-'), built)
  assert.match(built, /\/whatsapp-bridge/u)
})

test('a component feed already live at a newer version stops the publish', async () => {
  const pin = { version: '0.1.0', hostSha256: '0'.repeat(64), licenseSha256: '0'.repeat(64) }
  const plan = whatsappBridgePlan(Buffer.from('// v2'), Buffer.from('GPL'), pin, '0.2.0')
  const site = bucket({
    'desktop/stable/whatsapp-bridge/latest.json': {
      body: JSON.stringify({ version: '0.3.0', files: [] }),
      etag: '"live"',
    },
  })

  Object.assign(process.env, env)
  await assert.rejects(announcementState(plan, site.send), /0\.3\.0 is already published/u)
  assert.equal(
    (await announcementState({ ...plan, version: '0.4.0' }, site.send)).get(
      'desktop/stable/whatsapp-bridge/latest.json',
    ),
    '"live"',
  )
})

test('the WhatsApp bridge pin is read from the app source as formatted', () => {
  const source = readFileSync(
    new URL('../../electron/mexerica/whatsapp-bridge-component.ts', import.meta.url),
    'utf8',
  )
  const pin = whatsappBridgePin(source)

  assert.match(pin.version, /^\d+\.\d+\.\d+$/u)
  assert.match(pin.hostSha256, /^[a-f0-9]{64}$/u)
  assert.match(pin.licenseSha256, /^[a-f0-9]{64}$/u)
})

test('desktop-files sends the files of a newer release and leaves the feeds alone', async () => {
  Object.assign(process.env, env)
  const dir = release(goodFeed, {
    'Mexerica-1.2.3-arm64.zip': zip,
    'Mexerica-1.2.3-arm64.zip.blockmap': zipMap,
  })
  const site = bucket({
    'desktop/stable/latest-mac.yml': { body: 'version: 1.2.2\n', etag: '"live"' },
  })
  const plan = await desktopFilesPlan(dir, site.send)

  assert.deepEqual(plan.feeds, [])
  assert.deepEqual(
    plan.files.map((f) => f.key),
    ['desktop/stable/Mexerica-1.2.3-arm64.zip', 'desktop/stable/Mexerica-1.2.3-arm64.zip.blockmap'],
  )
  assert.ok(plan.files.every((f) => !f.key.endsWith('.sig')))
  assert.ok(site.requests.every((r) => r.method === 'GET'))

  site.objects['desktop/stable/latest-mac.yml'] = {
    body: 'version: 1.2.3\nother: feed\n',
    etag: '"x"',
  }
  await assert.rejects(desktopFilesPlan(dir, site.send), /1\.2\.3 is already published/u)
  rmSync(dir, { recursive: true, force: true })
})

test('the live Desktop feeds and signatures are saved from the bucket for a rollback', async () => {
  Object.assign(process.env, env)
  const objects = {}

  for (const feed of ['latest-mac.yml', 'latest.yml', 'latest-linux.yml']) {
    objects[`desktop/stable/${feed}`] = { body: 'version: 1.2.2\n', etag: '"f"' }
    objects[`desktop/stable/${feed}.sig`] = { body: 'sig\n', etag: '"s"' }
  }
  const site = bucket(objects)
  const dir = mkdtempSync(join(tmpdir(), 'reversao-'))

  assert.equal(await backupFeeds(dir, site.send), '1.2.2')
  assert.equal(readFileSync(join(dir, 'latest-linux.yml.sig'), 'utf8'), 'sig\n')
  assert.ok(site.requests.every((r) => r.method === 'GET'))
  delete objects['desktop/stable/latest.yml.sig']
  await assert.rejects(backupFeeds(dir, site.send), /latest\.yml\.sig is not in the bucket/u)
  rmSync(dir, { recursive: true, force: true })
})

test('an uploaded file is read back from the bucket byte for byte', async () => {
  Object.assign(process.env, env)
  const site = bucket({ 'desktop/stable/a.zip': { body: 'zip', etag: '"z"' } })

  await readStored({ key: 'desktop/stable/a.zip', bytes: Buffer.from('zip') }, site.send)
  await assert.rejects(
    readStored({ key: 'desktop/stable/a.zip', bytes: Buffer.from('other') }, site.send),
    /differs from the local file/u,
  )
  await assert.rejects(
    readStored({ key: 'desktop/stable/b.zip', bytes: Buffer.from('zip') }, site.send),
    /differs from the local file/u,
  )
})

const macFeed = (dmg) => `version: 1.2.3
files:
  - url: Mexerica-1.2.3-arm64.zip
    sha512: ${sha512(zip)}
    size: ${zip.length}
  - url: Mexerica-1.2.3-arm64.dmg
    sha512: ${sha512(dmg)}
    size: ${dmg.length}
path: Mexerica-1.2.3-arm64.zip
sha512: ${sha512(zip)}
releaseDate: '2026-12-21T03:27:00.000Z'
`

test('a DMG stapled after the build is restated in the feed, and nothing else changes', () => {
  const built = Buffer.from('dmg as electron-builder signed it')
  const stapled = Buffer.from('dmg with its notarization ticket stapled')
  const dir = release(macFeed(built), {
    'Mexerica-1.2.3-arm64.zip': zip,
    'Mexerica-1.2.3-arm64.zip.blockmap': zipMap,
    'Mexerica-1.2.3-arm64.dmg': stapled,
  })
  const feed = join(dir, 'latest-mac.yml')

  assert.throws(() => desktopPlan(dir), /Mexerica-1\.2\.3-arm64\.dmg: size differs/u)
  refreshFeed(feed, [join(dir, 'Mexerica-1.2.3-arm64.dmg')])
  assert.equal(readFileSync(feed, 'utf8'), macFeed(stapled))
  assert.deepEqual(
    desktopPlan(dir).files.map((f) => f.key),
    [
      'desktop/stable/Mexerica-1.2.3-arm64.zip',
      'desktop/stable/Mexerica-1.2.3-arm64.zip.blockmap',
      'desktop/stable/Mexerica-1.2.3-arm64.dmg',
    ],
  )
  refreshFeed(feed, [join(dir, 'Mexerica-1.2.3-arm64.dmg')])
  assert.equal(readFileSync(feed, 'utf8'), macFeed(stapled))
})

test('only a file the feed names once, and not its top-level path, is restated', () => {
  const dmg = Buffer.from('dmg')
  const dir = release(macFeed(dmg), {
    'Mexerica-1.2.3-arm64.zip': zip,
    'Mexerica-1.2.3-x64.dmg': dmg,
  })
  const feed = join(dir, 'latest-mac.yml')
  const before = readFileSync(feed, 'utf8')

  assert.throws(
    () => refreshFeed(feed, [join(dir, 'Mexerica-1.2.3-x64.dmg')]),
    /once, not 0 times/u,
  )
  assert.throws(() => refreshFeed(feed, [join(dir, 'Mexerica-1.2.3-arm64.zip')]), /top-level path/u)
  assert.throws(() => refreshFeed(feed, []), /name the installers/u)
  writeFileSync(
    feed,
    before.replace(
      'path:',
      `  - url: Mexerica-1.2.3-x64.dmg\n    sha512: x\n    size: 1\n  - url: Mexerica-1.2.3-x64.dmg\n    sha512: x\n    size: 1\npath:`,
    ),
  )
  assert.throws(
    () => refreshFeed(feed, [join(dir, 'Mexerica-1.2.3-x64.dmg')]),
    /once, not 2 times/u,
  )
  writeFileSync(feed, before)
  assert.equal(readFileSync(feed, 'utf8'), before)
})

/**
 * Stand-ins for the macOS tools on PATH, so the order and the refusals of the Mac check run
 * anywhere. Each call is logged; FAKE_<TOOL> makes that tool fail.
 */
function fakeMacTools(t, fails = {}) {
  const bin = mkdtempSync(join(tmpdir(), 'publicar-bin-'))
  const log = join(bin, 'calls.log')
  const tool = (name, body) => {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }

  tool(
    'codesign',
    `case "$1" in
  --verify) [ -n "$FAKE_CODESIGN" ] && exit 1; exit 0 ;;
  -dvv) printf 'Authority=Developer ID Application: Test (ABCDE12345)\\nTeamIdentifier=ABCDE12345\\n' >&2 ;;
esac`,
  )
  tool(
    'xcrun',
    '[ -n "$FAKE_XCRUN" ] && { echo "does not have a ticket stapled" >&2; exit 65; }; exit 0',
  )
  tool(
    'spctl',
    `if [ -n "$FAKE_SPCTL" ]; then printf '%s: rejected\\nsource=Unnotarized Developer ID\\n' "$7" >&2; exit 3; fi
printf '%s: accepted\\nsource=Notarized Developer ID\\n' "$7" >&2`,
  )
  tool('hdiutil', '[ "$1" = attach ] && mkdir -p "$6/Mexerica.app"; exit 0')
  const saved = { PATH: process.env.PATH, APPLE_TEAM_ID: process.env.APPLE_TEAM_ID }

  process.env.PATH = `${bin}:${process.env.PATH}`
  process.env.APPLE_TEAM_ID = 'ABCDE12345'
  for (const name of ['CODESIGN', 'XCRUN', 'SPCTL'])
    if (fails[name]) process.env[`FAKE_${name}`] = '1'
    else delete process.env[`FAKE_${name}`]
  t.after(() => {
    Object.assign(process.env, saved)
    for (const name of ['CODESIGN', 'XCRUN', 'SPCTL']) delete process.env[`FAKE_${name}`]
    rmSync(bin, { recursive: true, force: true })
  })

  return () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.replace(/\/\S*\/(Mexerica-1\.2\.3-arm64\.dmg|mnt)/gu, '<$1>'))
}

const dmgPlan = {
  files: [{ key: 'desktop/stable/Mexerica-1.2.3-arm64.dmg', bytes: Buffer.from('dmg') }],
}

test('a DMG is checked as a signed, stapled, notarized container before its app', (t) => {
  const calls = fakeMacTools(t)

  checkMacSignature(dmgPlan)
  assert.deepEqual(calls(), [
    'codesign --verify --strict <Mexerica-1.2.3-arm64.dmg>',
    'codesign -dvv <Mexerica-1.2.3-arm64.dmg>',
    'xcrun stapler validate <Mexerica-1.2.3-arm64.dmg>',
    'spctl --assess --type open --context context:primary-signature -vv <Mexerica-1.2.3-arm64.dmg>',
    'hdiutil attach -nobrowse -readonly -noautoopen -mountpoint <mnt> <Mexerica-1.2.3-arm64.dmg>',
    'codesign --verify --deep --strict <mnt>/Mexerica.app',
    'codesign -dvv <mnt>/Mexerica.app',
    'hdiutil detach <mnt> -quiet',
  ])
})

for (const [refusal, fails, last] of [
  ['an unsigned DMG', { CODESIGN: true }, 'codesign --verify --strict <Mexerica-1.2.3-arm64.dmg>'],
  [
    'a DMG without its ticket',
    { XCRUN: true },
    'xcrun stapler validate <Mexerica-1.2.3-arm64.dmg>',
  ],
  [
    'a DMG Gatekeeper refuses',
    { SPCTL: true },
    'spctl --assess --type open --context context:primary-signature -vv <Mexerica-1.2.3-arm64.dmg>',
  ],
])
  test(`${refusal} stops the check before it is opened`, (t) => {
    const calls = fakeMacTools(t, fails)

    assert.throws(() => checkMacSignature(dmgPlan))
    assert.equal(calls().at(-1), last)
    assert.ok(!calls().some((call) => call.startsWith('hdiutil')))
  })
