// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, createPublicKey, sign } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { DESKTOP_FEED_NAMES } from '../../electron/mexerica/desktop-update-channel.ts'
import {
  RELEASE_SIGNING_PUBLIC_KEY,
  signedByRelease,
  signedMessage,
} from '../../electron/mexerica/release-signing.ts'

const PREFIX = 'desktop/stable/'
const FEEDS = DESKTOP_FEED_NAMES
const SHA = /^[a-f0-9]{40}$/u
const SHA256 = /^[a-f0-9]{64}$/u
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/u
const ID = /^[1-9]\d{0,19}$/u
const RAW_SIGNATURE = /^[A-Za-z0-9+/]{86}==\n$/u
const MAX_FEED = 1024 * 1024
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const exact = (value, pattern) => typeof value === 'string' && pattern.exec(value)?.[0] === value
const strongTag = (value) => exact(value, /^"[\x21\x23-\x7e]+"$/u)

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

function releaseCut({
  source,
  workflow,
  version,
  run,
  attempt,
  artifact,
  artifactDigest,
  previousTools,
  policyDigest,
}) {
  requireThat(
    exact(source, SHA) && exact(workflow, SHA) && exact(version, VERSION),
    'invalid release cut',
  )
  requireThat(
    [run, attempt, artifact].every((id) => exact(id, ID)),
    'invalid artifact provenance',
  )
  requireThat(exact(artifactDigest, SHA256), 'invalid artifact digest')
  if (policyDigest !== undefined)
    requireThat(exact(policyDigest, SHA256), 'invalid Desktop recovery policy digest')

  if (previousTools !== undefined)
    requireThat(
      exact(previousTools?.sha, SHA) &&
        (previousTools.run === 'bootstrap' || exact(previousTools.run, ID)) &&
        exact(previousTools.digest, SHA256) &&
        [previousTools.files, previousTools.undone].every(
          (list) =>
            Array.isArray(list) && list.every((file) => exact(file, /^[A-Za-z0-9/_.-]{1,300}$/u)),
        ),
      'invalid approved tools comparison',
    )

  return {
    source,
    workflow,
    version,
    run,
    attempt,
    artifact,
    artifactDigest,
    previousTools,
    policyDigest,
  }
}

function installers(version) {
  const name = (suffix) => `Mexerica-${version}-${suffix}`

  return {
    'latest-mac.yml': ['arm64.zip', 'arm64.dmg', 'x64.zip', 'x64.dmg'].map(name),
    'latest.yml': [name('x64.exe')],
    'latest-linux.yml': ['x86_64.AppImage', 'amd64.deb'].map(name),
  }
}

function inventory(version) {
  const files = Object.values(installers(version)).flat()
  const maps = files.filter((name) => /\.(zip|exe)$/u.test(name)).map((name) => `${name}.blockmap`)

  return [...FEEDS, ...files, ...maps].sort()
}

const openFile = (dir, name) =>
  open(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)

async function smallFile(dir, name, limit) {
  const handle = await openFile(dir, name)

  try {
    const stat = await handle.stat()

    requireThat(
      stat.isFile() && stat.nlink === 1 && stat.size <= limit,
      `invalid release file: ${name}`,
    )

    return await handle.readFile()
  } finally {
    await handle.close()
  }
}

async function scanFiles(dir, version) {
  const names = inventory(version)
  const actual = (await readdir(dir)).sort()
  const manifest = actual.includes('SHA256SUMS.txt')

  requireThat(
    JSON.stringify(actual.filter((name) => name !== 'SHA256SUMS.txt')) === JSON.stringify(names),
    'unexpected release inventory',
  )
  const files = {}
  const feeds = new Map()
  for (const name of names) {
    const handle = await openFile(dir, name)

    try {
      const stat = await handle.stat()

      requireThat(
        stat.isFile() && stat.nlink === 1 && stat.size > 0,
        `invalid release file: ${name}`,
      )
      const sha256 = createHash('sha256')
      const sha512 = createHash('sha512')
      let size = 0
      if (FEEDS.includes(name)) {
        requireThat(stat.size <= MAX_FEED, `feed too large: ${name}`)
        const bytes = await handle.readFile()

        feeds.set(name, bytes)
        size = bytes.length
        sha256.update(bytes)
        sha512.update(bytes)
      } else {
        for await (const chunk of handle.createReadStream({ autoClose: false })) {
          size += chunk.length
          sha256.update(chunk)
          sha512.update(chunk)
        }
      }
      requireThat(size === stat.size, `file changed: ${name}`)
      files[name] = { size, sha256: sha256.digest('hex'), sha512: sha512.digest('base64') }
    } finally {
      await handle.close()
    }
  }
  if (manifest) {
    const text = (await smallFile(dir, 'SHA256SUMS.txt', 16 * 1024)).toString('utf8')
    const lines = text.trimEnd().split('\n').sort()
    const expected = names.map((name) => `${files[name].sha256}  ${name}`).sort()

    requireThat(
      JSON.stringify(lines) === JSON.stringify(expected),
      'manifest differs from release bytes',
    )
  }

  return { files, feeds }
}

export async function makeReceipt(dir, cut) {
  const provenance = releaseCut(cut)
  const { files, feeds } = await scanFiles(dir, provenance.version)
  const { default: yaml } = await import('js-yaml')
  const { blockmapSize } = await import('./publicar-downloads.mjs')

  for (const [name, names] of Object.entries(installers(provenance.version))) {
    const bytes = feeds.get(name)
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const feed = yaml.load(text, { schema: yaml.FAILSAFE_SCHEMA })
    const expected = new Set(names)

    requireThat(
      feed?.version === provenance.version && Array.isArray(feed.files),
      `invalid feed: ${name}`,
    )
    for (const entry of feed.files) {
      requireThat(expected.delete(entry?.url), `unexpected or duplicate entry: ${name}`)
      const file = files[entry.url]

      requireThat(
        String(file.size) === entry.size && file.sha512 === entry.sha512,
        `installer does not match: ${name}`,
      )
      if (entry.url.endsWith('.AppImage'))
        requireThat(
          /^[1-9]\d*$/u.test(entry.blockMapSize) && Number(entry.blockMapSize) < file.size,
          'invalid embedded blockmap size',
        )
    }
    requireThat(
      expected.size === 0 && feed.path === names[0] && feed.sha512 === files[names[0]].sha512,
      `incomplete or inconsistent feed: ${name}`,
    )
  }
  for (const name of Object.keys(files).filter((key) => key.endsWith('.blockmap'))) {
    const bytes = await smallFile(dir, name, 16 * 1024 * 1024)

    requireThat(
      digest(bytes) === files[name].sha256 && blockmapSize(bytes) === files[name.slice(0, -9)].size,
      `blockmap does not match: ${name}`,
    )
  }
  const receipt = Buffer.from(`${JSON.stringify({ schema: 1, cut: provenance, files })}\n`)

  return { receipt, sha256: digest(receipt) }
}

function readReceipt(receipt, approval) {
  requireThat(
    receipt.length <= 32 * 1024 && digest(receipt) === approval.sha256,
    'receipt does not match the approved digest',
  )
  const { schema, cut, files } = JSON.parse(receipt)
  const expected = releaseCut(approval.cut)

  requireThat(
    schema === 1 && JSON.stringify(cut) === JSON.stringify(expected),
    'receipt does not match the approved cut',
  )
  requireThat(
    JSON.stringify(Object.keys(files).sort()) === JSON.stringify(inventory(cut.version)),
    'invalid receipt inventory',
  )
  requireThat(
    Object.values(files).every(
      ({ size, sha256 }) => Number.isSafeInteger(size) && size > 0 && SHA256.test(sha256),
    ),
    'invalid receipt file',
  )

  return { cut, files }
}

export function verifiedDesktopReceipt(receipt, sha256) {
  if (receipt.length > 32 * 1024 || digest(receipt) !== sha256)
    throw new Error('Receipt does not match the approved digest')
  const { cut } = JSON.parse(receipt)

  return readReceipt(receipt, { cut, sha256 })
}

function checkPair(name, bytes, signature, trust) {
  requireThat(
    Buffer.isBuffer(bytes) && bytes.length <= MAX_FEED && Buffer.isBuffer(signature),
    `incomplete feed pair: ${name}`,
  )
  const text = signature.toString('utf8')

  requireThat(
    exact(text, RAW_SIGNATURE) && signedByRelease(`${PREFIX}${name}`, bytes, text, trust),
    `invalid feed signature: ${name}`,
  )
}

export async function approvedDesktopFiles(dir, receipt, approval) {
  const { cut, files } = readReceipt(receipt, approval)
  const scanned = await scanFiles(dir, cut.version)

  requireThat(
    JSON.stringify(scanned.files) === JSON.stringify(files),
    'release bytes do not match the approved receipt',
  )

  return { cut, files, feeds: scanned.feeds }
}

export function checkDesktopSigningKey(privateKey, trust) {
  const key = createPublicKey(privateKey)

  requireThat(
    key.asymmetricKeyType === 'ed25519' &&
      key.export({ format: 'jwk' }).x === Buffer.from(trust, 'base64').toString('base64url'),
    'signing key does not match the release trust root',
  )
}

export async function signDesktopFeeds(
  dir,
  receipt,
  approval,
  privateKey,
  trust = RELEASE_SIGNING_PUBLIC_KEY,
) {
  const { feeds } = await approvedDesktopFiles(dir, receipt, approval)

  checkDesktopSigningKey(privateKey, trust)
  const pairs = new Map()

  for (const [name, bytes] of feeds) {
    const signature = Buffer.from(
      `${sign(null, signedMessage(`${PREFIX}${name}`, bytes), privateKey).toString('base64')}\n`,
    )

    checkPair(name, bytes, signature, trust)
    pairs.set(name, bytes)
    pairs.set(`${name}.sig`, signature)
  }

  return pairs
}

function feedVersion(bytes) {
  return /^version:\s*['"]?([^'"\s]+)/mu.exec(bytes.toString('utf8'))?.[1]
}

function newer(candidate, current) {
  const parts = (version) => version.split('.').map(Number)
  const before = parts(current)
  const diff = parts(candidate).map((part, index) => part - before[index])

  return (diff.find((part) => part !== 0) ?? 0) > 0
}

export async function promoteDesktopFeeds({
  receipt,
  approval,
  pairs,
  store,
  saveBackup,
  trust = RELEASE_SIGNING_PUBLIC_KEY,
}) {
  const { cut, files } = readReceipt(receipt, approval)
  const names = FEEDS.flatMap((name) => [name, `${name}.sig`])

  requireThat(pairs.size === names.length, 'expected exactly three feed pairs')
  for (const name of FEEDS) {
    const bytes = pairs.get(name)

    checkPair(name, bytes, pairs.get(`${name}.sig`), trust)
    requireThat(
      digest(bytes) === files[name].sha256 && feedVersion(bytes) === cut.version,
      `feed does not match the approved receipt: ${name}`,
    )
  }
  for (const name of Object.keys(files).filter((key) => !FEEDS.includes(key))) {
    const object = await store.get(`${PREFIX}${name}`)

    requireThat(
      object?.sha256 === files[name].sha256 && object.size === files[name].size,
      `versioned object does not match: ${name}`,
    )
  }
  const before = new Map()
  for (const name of names) {
    const object = await store.get(`${PREFIX}${name}`)

    requireThat(
      strongTag(object?.etag) && Buffer.isBuffer(object.bytes),
      `cannot safely replace: ${name}`,
    )
    before.set(name, { etag: object.etag, bytes: Buffer.from(object.bytes) })
  }
  const live = feedVersion(before.get(FEEDS[0]).bytes)

  requireThat(
    VERSION.test(live) && newer(cut.version, live),
    'release is not newer than the live feeds',
  )
  for (const name of FEEDS) {
    const bytes = before.get(name).bytes

    checkPair(name, bytes, before.get(`${name}.sig`).bytes, trust)
    requireThat(feedVersion(bytes) === live, 'live feeds are inconsistent')
  }
  await saveBackup(
    live,
    new Map(
      [...before].map(([name, object]) => [name, { ...object, bytes: Buffer.from(object.bytes) }]),
    ),
  )

  const written = []
  try {
    for (const name of names) {
      const etag = await store.compareAndSwap(
        `${PREFIX}${name}`,
        pairs.get(name),
        before.get(name).etag,
      )

      requireThat(strongTag(etag), `unconfirmed write: ${name}`)
      written.push([name, etag])
    }
    for (const name of names) {
      const object = await store.get(`${PREFIX}${name}`)

      requireThat(object?.bytes?.equals(pairs.get(name)), `readback differs: ${name}`)
    }
  } catch (error) {
    const unresolved = []

    for (const [name, etag] of written.reverse()) {
      try {
        await store.compareAndSwap(`${PREFIX}${name}`, before.get(name).bytes, etag)
        const restored = await store.get(`${PREFIX}${name}`)

        requireThat(restored?.bytes?.equals(before.get(name).bytes), 'rollback readback differs')
      } catch {
        unresolved.push(name)
      }
    }
    if (unresolved.length)
      throw new Error(
        `promotion interrupted; rollback could not restore: ${unresolved.join(', ')}`,
        { cause: error },
      )
    throw error
  }
}
