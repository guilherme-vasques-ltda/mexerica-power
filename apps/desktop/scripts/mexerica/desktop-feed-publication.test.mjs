import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'

import {
  desktopAnnouncementPath,
  readDesktopRecovery,
} from '../../electron/mexerica/desktop-feed-recovery.ts'
import {
  DESKTOP_ANNOUNCEMENT,
  DESKTOP_FEED_NAMES,
  DESKTOP_FEED_PATH,
  DESKTOP_RECOVERY,
  desktopUpdateChannel,
} from '../../electron/mexerica/desktop-update-channel.ts'
import {
  RELEASE_SIGNING_PUBLIC_KEY,
  signedMessage,
} from '../../electron/mexerica/release-signing.ts'
import {
  highestVersionFile,
  readSignedUpdateFeed,
  verifiedFeed,
} from '../../electron/mexerica/signed-update-feed.ts'

import { publishDesktopAnnouncement } from './desktop-feed-publication.mjs'
import { signRecovery } from './desktop-feed-recovery-sign.mjs'
import { makeReceipt, signDesktopFeeds } from './desktop-feed-release.mjs'
import { DESKTOP_FEED_BUCKET, desktopFeedStore } from './desktop-feed-store.mjs'
import { checkDesktopBridgeChannel } from './publicar-downloads.mjs'

const digest = (bytes, algorithm = 'sha256', encoding = 'hex') =>
  createHash(algorithm).update(bytes).digest(encoding)
const legacy = 'desktop/stable'
const targets = [
  ['darwin', ['arm64.zip', 'arm64.dmg', 'x64.zip', 'x64.dmg']],
  ['win32', ['x64.exe']],
  ['linux', ['x86_64.AppImage', 'amd64.deb']],
]

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-publication-'))

  t.after(() => rmSync(dir, { force: true, recursive: true }))

  return dir
}

function keypair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')

  return {
    privateKey,
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64'),
  }
}

async function release(t, version, keys) {
  const dir = directory(t)
  const cut = {
    version,
    source: '1'.repeat(40),
    workflow: '2'.repeat(40),
    artifactDigest: '3'.repeat(64),
    run: '50',
    attempt: '1',
    artifact: '51',
  }

  for (const [index, [, suffixes]] of targets.entries()) {
    const entries = suffixes.map((suffix) => {
      const name = `Mexerica-${version}-${suffix}`
      const bytes = Buffer.from(`Desktop stub installer: ${name}\n`)

      writeFileSync(join(dir, name), bytes)
      if (/\.(zip|exe)$/u.test(suffix))
        writeFileSync(
          join(dir, `${name}.blockmap`),
          gzipSync(JSON.stringify({ files: [{ sizes: [bytes.length] }] })),
        )

      const rows = [
        `  - url: ${name}`,
        `    sha512: ${digest(bytes, 'sha512', 'base64')}`,
        `    size: ${bytes.length}`,
      ]

      if (suffix.endsWith('.AppImage')) rows.push('    blockMapSize: 16')

      return rows
    })

    writeFileSync(
      join(dir, DESKTOP_FEED_NAMES[index]),
      [
        `version: ${version}`,
        'files:',
        ...entries.flat(),
        entries[0][0].replace('  - url:', 'path:'),
        entries[0][1].trim(),
        '',
      ].join('\n'),
    )
  }
  const { receipt, sha256 } = await makeReceipt(dir, cut)

  return {
    dir,
    receipt,
    approval: { cut, sha256 },
    policy: { epoch: 0, publicKey: keys.publicKey, minVersion: '9.0.0' },
    confirmPolicy: async () => {},
    ...keys,
  }
}

async function site(t) {
  const objects = new Map()
  const requests = []
  const fail = {}
  const put = (name, bytes) => objects.set(name, { bytes, etag: `"${digest(bytes)}"` })
  const server = createServer(async (req, res) => {
    const origin = req.url.startsWith('/origin/')
    const path = req.url.split('?')[0].replace(/^\/(?:origin|edge)\//u, '')
    const name = origin ? path.replace(`${DESKTOP_FEED_BUCKET}/`, '') : path
    const before = objects.get(name)

    requests.push({
      origin,
      method: req.method,
      name,
      range: req.headers.range,
      cache: req.headers['cache-control'],
    })
    if (origin && name === DESKTOP_RECOVERY) return res.writeHead(403).end()
    if (req.method === 'PUT' && origin) {
      const chunks = []

      for await (const chunk of req) chunks.push(chunk)
      if (fail.stage === name) return res.writeHead(503).end()
      if (fail.conflict === name) return res.writeHead(412).end()
      const matches = before
        ? req.headers['if-match'] === before.etag
        : req.headers['if-none-match'] === '*'

      if (!matches) return res.writeHead(412).end()
      const bytes = Buffer.concat(chunks)

      if (req.headers['x-amz-content-sha256'] !== digest(bytes)) return res.writeHead(400).end()
      put(name, bytes)

      return res.writeHead(200).end()
    }
    if (!before || (!origin && name.startsWith('rollback/'))) return res.writeHead(404).end()
    if (!origin && fail.temporaryRead === name) {
      fail.temporaryRead = null

      return res.writeHead(503).end()
    }
    if (!origin && fail.edge === name && before.etag !== fail.prior) {
      fail.edge = null

      return res.writeHead(200).end('different bytes')
    }
    if (req.headers.range === 'bytes=0-0')
      return res
        .writeHead(206, { 'content-range': `bytes 0-0/${before.bytes.length}` })
        .end(before.bytes.subarray(0, 1))

    res.writeHead(200, { etag: before.etag }).end(before.bytes)
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(
    () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  )
  const origin = `http://127.0.0.1:${server.address().port}`
  const store = desktopFeedStore(
    {
      R2_ACCOUNT_ID: 'a'.repeat(32),
      R2_DOWNLOADS_ACCESS_KEY_ID: 'disposable-test-id',
      R2_DOWNLOADS_SECRET_ACCESS_KEY: 'disposable-test-value',
    },
    (url, options) => {
      const parsed = new URL(url)
      const side = parsed.hostname.endsWith('.r2.cloudflarestorage.com') ? 'origin' : 'edge'

      return fetch(`${origin}/${side}${parsed.pathname}${parsed.search}`, options)
    },
  )
  const read = async (url) => {
    const response = await fetch(`${origin}/edge${url.pathname}${url.search}`)

    return response.ok ? response.text() : null
  }

  return { objects, requests, fail, put, store, read }
}

function recoveryFixture(put, initialKey, offline = keypair(), bridgeVersion = '9.0.0') {
  const trust = { offlineKey: offline.publicKey, bridgeVersion }
  const make = (epoch, publicKey, minVersion = bridgeVersion) =>
    signRecovery({ epoch, publicKey, minVersion }, offline.privateKey, initialKey, trust)
  const install = (text) => put(DESKTOP_RECOVERY, Buffer.from(text))

  install(make(0, initialKey))

  return { trust, make, install }
}

function client(t, publicKey, recovery, path = 'latest.yml') {
  const stateFile = join(directory(t), 'highest.json')
  const highest = highestVersionFile(stateFile)
  const url = new URL(`https://download.invalid/${DESKTOP_FEED_PATH}/${path}`)
  const check = (reader, key = publicKey) =>
    verifiedFeed(reader, url, {
      path: DESKTOP_FEED_PATH,
      publicKey: key,
      recovery,
      highest: highestVersionFile(stateFile),
    })

  return { check, highest }
}

test('an older client skips releases to the frozen bridge, then uses the separate channel on all platforms', async (t) => {
  const { store, read, put, requests } = await site(t)
  const original = await release(t, '9.2.0', keypair())
  const next = await release(t, '9.4.0', keypair())
  const pairs = await signDesktopFeeds(
    original.dir,
    original.receipt,
    original.approval,
    original.privateKey,
    original.publicKey,
  )

  for (const [name, bytes] of pairs) put(`${legacy}/${name}`, bytes)
  const { trust } = recoveryFixture(put, next.publicKey, original, '9.2.0')

  await publishDesktopAnnouncement({ ...next, store })
  const channel = desktopUpdateChannel(next.publicKey, trust)

  for (const [index, [platform, suffixes]] of targets.entries()) {
    const stateFile = join(directory(t), 'highest.json')
    const highest = highestVersionFile(stateFile)
    const feed = DESKTOP_FEED_NAMES[index]

    highest.write('9.0.0')
    const legacyUrl = new URL(`https://download.invalid/${legacy}/${feed}`)

    assert.match(
      await verifiedFeed(read, legacyUrl, { path: legacy, publicKey: original.publicKey, highest }),
      /^version: 9\.2\.0$/mu,
    )
    assert.equal(highest.read(), '9.2.0')
    let providerOptions

    readSignedUpdateFeed(
      {
        setFeedURL: (options) => {
          providerOptions = options
        },
      },
      stateFile,
      channel,
    )
    const provider = new providerOptions.updateProvider(
      providerOptions,
      { channel: 'latest', isAddNoCacheQuery: false },
      {
        platform,
        isUseMultipleRangeRequest: true,
        executor: { request: ({ path }) => read(new URL(path, channel.url)) },
      },
    )
    const update = await provider.getLatestVersion()

    assert.equal(provider.isUseMultipleRangeRequest, false)
    assert.equal(update.version, '9.4.0', platform)
    assert.equal(highestVersionFile(stateFile).read(), '9.4.0', platform)
    assert.deepEqual(
      update.files.map(({ url }) => url),
      suffixes.map((suffix) => `Mexerica-9.4.0-${suffix}`),
    )
    assert.ok(
      provider
        .resolveFiles(update)
        .every(({ url }) => url.pathname.startsWith(`/${DESKTOP_FEED_PATH}/`)),
    )
    await assert.rejects(
      verifiedFeed(read, legacyUrl, { path: legacy, publicKey: original.publicKey, highest }),
      /older than/u,
    )
    assert.match(
      await verifiedFeed(read, legacyUrl, { path: legacy, publicKey: original.publicKey }),
      /^version: 9\.2\.0$/mu,
    )
  }
  const ranges = requests.filter(({ range }) => range === 'bytes=0-0')

  assert.equal(ranges.length, 20)
  assert.equal(
    requests.filter(({ method, name }) => method === 'PUT' && name === DESKTOP_ANNOUNCEMENT).length,
    1,
  )
  assert.equal(
    requests.find(({ method, name }) => method === 'PUT' && name === DESKTOP_ANNOUNCEMENT).cache,
    'no-store',
  )
})

test('wrong key, changed file, incomplete staging and wrong live version cannot advertise a release', async (t) => {
  const { store, objects, fail, put, read } = await site(t)
  const keys = keypair()
  const before = await release(t, '9.2.0', keys)
  const next = await release(t, '9.4.0', keys)

  assert.throws(() => desktopUpdateChannel(RELEASE_SIGNING_PUBLIC_KEY), /separate public key/u)
  await assert.rejects(
    publishDesktopAnnouncement({ ...before, privateKey: keypair().privateKey, store }),
    /trust root/u,
  )
  assert.equal(objects.size, 0)
  const { trust } = recoveryFixture(put, keys.publicKey)
  const { check } = client(t, keys.publicKey, trust)

  await publishDesktopAnnouncement({ ...before, store })
  const live = objects.get(DESKTOP_ANNOUNCEMENT)
  const name = 'Mexerica-9.4.0-x64.exe'
  const local = join(next.dir, name)
  const installer = readFileSync(local)

  writeFileSync(local, 'changed installer')
  await assert.rejects(publishDesktopAnnouncement({ ...next, store }), /release bytes/u)
  writeFileSync(local, installer)
  fail.stage = `${DESKTOP_FEED_PATH}/${name}`
  await assert.rejects(publishDesktopAnnouncement({ ...next, store }), /Cannot write/u)
  assert.equal(objects.get(DESKTOP_ANNOUNCEMENT), live)
  fail.stage = null
  put(`${DESKTOP_FEED_PATH}/${name}`, Buffer.from('different remote installer'))
  await assert.rejects(
    publishDesktopAnnouncement({ ...next, store }),
    /differs from the approved receipt/u,
  )
  assert.equal(objects.get(DESKTOP_ANNOUNCEMENT), live)
  const old = await release(t, '9.1.0', keys)

  await assert.rejects(publishDesktopAnnouncement({ ...old, store }), /not newer/u)
  await assert.rejects(check(read, keypair().publicKey), /not signed/u)
  const { payload, signature } = JSON.parse(live.bytes.toString('utf8'))
  const bundle = JSON.parse(Buffer.from(payload, 'base64'))

  bundle.feeds['latest-linux.yml'] = bundle.feeds['latest-linux.yml'].replace('9.2.0', '9.1.0')
  const mixed = Buffer.from(JSON.stringify(bundle))
  const verify = (sig) => {
    put(
      DESKTOP_ANNOUNCEMENT,
      Buffer.from(JSON.stringify({ payload: mixed.toString('base64'), signature: sig })),
    )

    return check(read)
  }

  await assert.rejects(verify(signature), /not signed/u)
  await assert.rejects(
    verify(
      sign(null, signedMessage(DESKTOP_ANNOUNCEMENT, mixed), keys.privateKey).toString('base64'),
    ),
    /not signed/u,
  )
})

test('a failed edge check restores the exact prior bytes without making clients downgrade', async (t) => {
  const { store, objects, fail, read, requests, put } = await site(t)
  const keys = keypair()
  const before = await release(t, '9.2.0', keys)
  const next = await release(t, '9.4.0', keys)
  const { trust } = recoveryFixture(put, keys.publicKey)
  const { check } = client(t, keys.publicKey, trust, 'latest-linux.yml')

  await publishDesktopAnnouncement({ ...before, store })
  const live = objects.get(DESKTOP_ANNOUNCEMENT)

  fail.edge = DESKTOP_ANNOUNCEMENT
  fail.prior = live.etag
  await assert.rejects(
    publishDesktopAnnouncement({
      ...next,
      store: {
        ...store,
        async readEdge(key) {
          const latest = objects.get(key)

          if (key === DESKTOP_ANNOUNCEMENT && latest.etag !== live.etag && fail.edge)
            assert.match(
              await check(async (url) =>
                url.pathname === `/${DESKTOP_RECOVERY}` ? read(url) : latest.bytes.toString('utf8'),
              ),
              /^version: 9\.4\.0$/mu,
            )

          return store.readEdge(key)
        },
      },
    }),
    /differs at the edge/u,
  )
  assert.deepEqual(objects.get(DESKTOP_ANNOUNCEMENT), live)
  assert.deepEqual(objects.get(`rollback/0/9.2.0/${digest(live.bytes)}.json`)?.bytes, live.bytes)
  await assert.rejects(check(read), /older than 9\.4\.0/u)
  const corrective = await release(t, '9.5.0', keys)

  fail.conflict = DESKTOP_ANNOUNCEMENT
  await assert.rejects(
    publishDesktopAnnouncement({ ...corrective, store }),
    /changed while publishing/u,
  )
  assert.deepEqual(objects.get(DESKTOP_ANNOUNCEMENT), live)
  assert.equal(
    requests.filter(({ method, name }) => method === 'PUT' && name === DESKTOP_ANNOUNCEMENT).length,
    4,
  )
  fail.conflict = null
  await publishDesktopAnnouncement({ ...corrective, store })
  assert.match(await check(read), /^version: 9\.5\.0$/mu)
})

test('a failed first announcement is closed to readers and can be published again', async (t) => {
  const { store, objects, fail, read, put } = await site(t)
  const candidate = await release(t, '9.2.0', keypair())
  const { trust } = recoveryFixture(put, candidate.publicKey)
  const { check } = client(t, candidate.publicKey, trust)

  fail.edge = DESKTOP_ANNOUNCEMENT
  await assert.rejects(publishDesktopAnnouncement({ ...candidate, store }), /differs at the edge/u)
  assert.equal(objects.get(DESKTOP_ANNOUNCEMENT).bytes.toString('utf8'), '{}\n')
  await assert.rejects(check(read), /not signed/u)
  await publishDesktopAnnouncement({ ...candidate, store })
  assert.match(await check(read), /^version: 9\.2\.0$/mu)
})

test('the bridge requires a live compatible announcement and retries a transient download read', async (t) => {
  const { store, put, read, fail, requests } = await site(t)
  const initial = keypair()
  const candidate = await release(t, '9.3.0', initial)
  const { trust, install, make } = recoveryFixture(put, initial.publicKey, keypair(), '9.2.0')
  const channel = desktopUpdateChannel(initial.publicKey, trust)
  const send = async (url) => {
    const text = await read(new URL(url))

    return text === null ? new Response(null, { status: 404 }) : new Response(text)
  }

  await assert.rejects(checkDesktopBridgeChannel('9.2.0', channel, send), /not ready/u)
  const key = `${DESKTOP_FEED_PATH}/Mexerica-9.3.0-x64.exe`

  fail.temporaryRead = key
  await publishDesktopAnnouncement({ ...candidate, store })
  assert.equal(requests.filter(({ method, name }) => method === 'GET' && name === key).length, 7)
  await checkDesktopBridgeChannel('9.2.0', channel, send)
  await assert.rejects(checkDesktopBridgeChannel('9.4.0', channel, send), /at least as new/u)
  install(make(1, null))
  await assert.rejects(checkDesktopBridgeChannel('9.2.0', channel, send), /revoked/u)
})

test('the offline policy can revoke and replace trust, but cannot publish or silently restore old trust', async (t) => {
  const { store, objects, put, read } = await site(t)
  const offline = keypair()
  const online = keypair()
  const replacement = keypair()
  const { make, install, trust } = recoveryFixture(put, online.publicKey, offline, '9.2.0')
  const { check, highest } = client(t, online.publicKey, trust)
  const initial = make(0, online.publicKey)
  const poisoned = await release(t, '99.0.0', online)

  await assert.rejects(store.put(DESKTOP_RECOVERY, Buffer.from(initial), null), /HTTP 403/u)
  await publishDesktopAnnouncement({ ...poisoned, store })
  assert.match(await check(read), /^version: 99\.0\.0$/mu)
  const validCandidate = await release(t, '9.4.0', replacement)
  const forgedPolicy = signRecovery(
    { epoch: 1, publicKey: replacement.publicKey, minVersion: '9.2.0' },
    online.privateKey,
    offline.publicKey,
    { ...trust, offlineKey: online.publicKey },
  )

  install(forgedPolicy)
  await assert.rejects(check(read), /policy is not signed/u)
  assert.equal(highest.read(), '99.0.0')
  const revoked = make(1, null, '9.3.0')

  install(revoked)
  await assert.rejects(check(read), /temporarily revoked/u)
  assert.equal(highest.read(), '9.3.0')
  install(initial)
  await assert.rejects(check(read), /older or conflicts/u)
  install(make(1, replacement.publicKey, '9.3.0'))
  await assert.rejects(check(read), /older or conflicts/u)

  const newPolicyText = make(2, replacement.publicKey, '9.3.0')
  const policy = readDesktopRecovery(newPolicyText, online.publicKey, trust)
  const path = desktopAnnouncementPath(policy.epoch)

  install(newPolicyText)
  put(path, objects.get(DESKTOP_ANNOUNCEMENT).bytes)
  await assert.rejects(check(read), /announcement is not signed/u)
  objects.delete(path)
  await assert.rejects(check(read), /not signed/u)
  install(initial)
  await assert.rejects(check(read), /older or conflicts/u)
  install(newPolicyText)
  await assert.rejects(
    publishDesktopAnnouncement({
      ...validCandidate,
      policy,
      privateKey: offline.privateKey,
      store,
    }),
    /trust root/u,
  )
  await assert.rejects(
    publishDesktopAnnouncement({
      ...validCandidate,
      policy,
      store,
      confirmPolicy: async () => {
        throw new Error('A new recovery policy was published')
      },
    }),
    /A new recovery policy/u,
  )
  assert.equal(objects.has(path), false)
  await publishDesktopAnnouncement({
    ...validCandidate,
    policy,
    store,
    confirmPolicy: async (expected) => {
      const actual = readDesktopRecovery(
        (await store.readEdge(DESKTOP_RECOVERY)).toString('utf8'),
        online.publicKey,
        trust,
      )

      assert.equal(actual.id, expected.id)
    },
  })
  assert.match(await check(read), /^version: 9\.4\.0$/mu)
  assert.match(await client(t, online.publicKey, trust).check(read), /^version: 9\.4\.0$/mu)
  install(revoked)
  await assert.rejects(check(read), /older or conflicts/u)
})
