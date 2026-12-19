// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { mock } from 'node:test'

import { ComponentStore, parseRelease } from './plugin-components.ts'
import { signedMessage } from './release-signing.ts'

import type { ComponentRelease, ComponentSpec, Fetch } from './plugin-components.ts'

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const PUBLIC = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const other = generateKeyPairSync('ed25519').privateKey
const BASE = 'https://example.invalid'
const PATH = 'desktop/stable/demo'

const bytesOf = (version: string) => ({
  'run.mjs': Buffer.from(`// demo ${version}\n`),
  LICENSE: Buffer.from('license text\n'),
})

function releaseOf(version: string): ComponentRelease {
  return {
    version,
    files: Object.entries(bytesOf(version)).map(([name, bytes]) => ({
      name,
      sha256: sha256(bytes),
      size: bytes.length,
    })),
  }
}

const SPEC: ComponentSpec = {
  id: 'demo',
  path: PATH,
  entry: 'run.mjs',
  maxFileBytes: 1024,
  bundled: releaseOf('0.1.0'),
  extras: (release) => ({ 'SOURCE.txt': `demo ${release.version}\n` }),
}

type Site = Map<string, Buffer>

function signedFeed(site: Site, release: unknown, key = privateKey) {
  const bytes = Buffer.from(JSON.stringify(release))

  site.set(`${PATH}/latest.json`, bytes)
  site.set(
    `${PATH}/latest.json.sig`,
    Buffer.from(sign(null, signedMessage(`${PATH}/latest.json`, bytes), key).toString('base64')),
  )
}

function publish(site: Site, version: string, tamper = false) {
  for (const [name, bytes] of Object.entries(bytesOf(version)))
    site.set(
      `${PATH}/${version}/${name}`,
      tamper && name === 'run.mjs' ? Buffer.from('evil') : bytes,
    )
}

function fetchOf(site: Site, calls: string[] = []): Fetch {
  return async (url) => {
    calls.push(url)
    const bytes = site.get(url.slice(BASE.length + 1))

    return {
      ok: Boolean(bytes),
      status: bytes ? 200 : 404,
      arrayBuffer: async () => {
        const b = bytes ?? Buffer.alloc(0)

        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
      },
    }
  }
}

function storeOf(site: Site, root = mkdtempSync(path.join(tmpdir(), 'mexerica-component-'))) {
  return new ComponentStore(SPEC, root, { fetch: fetchOf(site), publicKey: PUBLIC, base: BASE })
}

test('without a signed feed yet, the version the app knows is installed and checked', async () => {
  const site: Site = new Map()

  publish(site, '0.1.0')
  const store = storeOf(site)
  const state = await store.install()

  assert.equal(state.installed?.version, '0.1.0')
  assert.equal(store.entry(), path.join(store.root, '0.1.0', 'run.mjs'))
  assert.equal(readFileSync(path.join(store.root, '0.1.0', 'SOURCE.txt'), 'utf8'), 'demo 0.1.0\n')
})

test('a signed feed installs its version, and an update keeps the one before to go back to', async () => {
  const site: Site = new Map()

  publish(site, '0.1.0')
  publish(site, '0.2.0')
  const store = storeOf(site)

  await store.install()
  signedFeed(site, releaseOf('0.2.0'))
  assert.equal((await store.latest())?.version, '0.2.0')
  const updated = await store.install()

  assert.equal(updated.installed?.version, '0.2.0')
  assert.equal(updated.previous?.version, '0.1.0')
  assert.match(store.entry(), /0\.2\.0/u)

  const back = store.rollback()

  assert.equal(back.installed?.version, '0.1.0')
  assert.equal(back.previous?.version, '0.2.0')
  assert.match(store.entry(), /0\.1\.0/u)
})

test('only the installed and the previous version stay on disk', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  for (const version of ['0.2.0', '0.3.0', '0.4.0']) {
    publish(site, version)
    signedFeed(site, releaseOf(version))
    await store.install()
  }
  assert.deepEqual(
    readdirSync(store.root)
      .filter((name) => /^\d/u.test(name))
      .sort(),
    ['0.3.0', '0.4.0'],
  )
})

test('a feed without a valid release signature is refused and nothing is installed', async () => {
  const site: Site = new Map()

  publish(site, '0.2.0')
  signedFeed(site, releaseOf('0.2.0'), other)
  const store = storeOf(site)

  await assert.rejects(store.install(), /not signed with the release key/u)
  assert.equal(store.state().installed, undefined)

  site.delete(`${PATH}/latest.json.sig`)
  await assert.rejects(store.install(), /not signed with the release key/u)
})

test('a signature for another file does not cover the feed', async () => {
  const site: Site = new Map()
  const bytes = Buffer.from(JSON.stringify(releaseOf('0.2.0')))

  publish(site, '0.2.0')
  site.set(`${PATH}/latest.json`, bytes)
  site.set(
    `${PATH}/latest.json.sig`,
    Buffer.from(
      sign(null, signedMessage('desktop/stable/other/latest.json', bytes), privateKey).toString(
        'base64',
      ),
    ),
  )
  await assert.rejects(storeOf(site).install(), /not signed/u)
})

test('an older signed feed served again cannot take the place of a newer one', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.3.0')
  signedFeed(site, releaseOf('0.3.0'))
  await store.install()
  signedFeed(site, releaseOf('0.2.0'))
  await assert.rejects(store.latest(), /older than 0\.3\.0/u)

  site.delete(`${PATH}/latest.json`)
  site.delete(`${PATH}/latest.json.sig`)
  store.uninstall()
  await assert.rejects(store.install(), /latest\.json is missing/u)
})

test('a downloaded file that does not match the feed is refused and nothing switches', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.1.0')
  await store.install()
  publish(site, '0.2.0', true)
  signedFeed(site, releaseOf('0.2.0'))
  await assert.rejects(store.install(), /does not match its checksum/u)
  assert.equal(store.state().installed?.version, '0.1.0')
  assert.equal(existsSync(path.join(store.root, '0.2.0')), false)
  assert.deepEqual(
    readdirSync(store.root).filter((n) => n.startsWith('.staging-')),
    [],
  )
})

test('an installed file changed on disk is refused before it runs', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.1.0')
  await store.install()
  writeFileSync(path.join(store.root, '0.1.0', 'run.mjs'), 'changed')
  assert.throws(() => store.entry(), /does not match its checksum/u)
})

test('uninstall removes the program and leaves nothing to run', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.1.0')
  await store.install()
  store.uninstall()
  assert.equal(store.state().installed, undefined)
  assert.throws(() => store.entry(), /not installed/u)
  assert.equal(existsSync(path.join(store.root, '0.1.0')), false)
})

test('a folder from before the state file counts as installed when it matches the known version', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'mexerica-component-'))

  mkdirSync(path.join(root, '0.1.0'))
  for (const [name, bytes] of Object.entries(bytesOf('0.1.0')))
    writeFileSync(path.join(root, '0.1.0', name), bytes)
  const store = storeOf(new Map(), root)

  assert.equal(store.state().installed?.version, '0.1.0')
  assert.match(store.entry(), /0\.1\.0/u)

  writeFileSync(path.join(root, '0.1.0', 'run.mjs'), 'changed')
  assert.equal(store.state().installed, undefined)
})

test('a release that names a file outside its folder, or an odd version, is not accepted', () => {
  const file = { name: 'run.mjs', sha256: 'a'.repeat(64), size: 1 }

  assert.ok(parseRelease({ version: '1.2.3', files: [file] }, 10))
  for (const name of ['../run.mjs', '/etc/x', 'a/b', '.hidden', ''])
    assert.equal(parseRelease({ version: '1.2.3', files: [{ ...file, name }] }, 10), null)
  for (const version of ['1.2', '1.2.3-beta', '01.2.3', '../1.2.3'])
    assert.equal(parseRelease({ version, files: [file] }, 10), null)
  assert.equal(parseRelease({ version: '1.2.3', files: [{ ...file, size: 11 }] }, 10), null)
  assert.equal(parseRelease({ version: '1.2.3', files: [file, file] }, 10), null)
  assert.equal(parseRelease({ version: '1.2.3', files: [] }, 10), null)
})

test('nothing earlier to go back to is an error, not a switch', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.1.0')
  await store.install()
  assert.throws(() => store.rollback(), /no earlier version/u)
  assert.equal(store.state().installed?.version, '0.1.0')
})

test('with the feed gone after a newer version, an update neither goes back nor replaces it', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.1.0')
  publish(site, '0.2.0')
  await store.install()
  signedFeed(site, releaseOf('0.2.0'))
  await store.install()
  site.delete(`${PATH}/latest.json`)
  site.delete(`${PATH}/latest.json.sig`)
  await assert.rejects(store.available(), /latest\.json is missing/u)
  await assert.rejects(store.install(), /latest\.json is missing/u)
  assert.equal(store.state().installed?.version, '0.2.0')

  store.rollback()
  await assert.rejects(store.install(), /latest\.json is missing/u)
  assert.equal(store.state().installed?.version, '0.1.0')
})

test('a state naming a version no signed feed named is refused before it runs', async () => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.2.0')
  signedFeed(site, releaseOf('0.2.0'))
  await store.install()
  assert.match(store.entry(), /0\.2\.0/u)

  const forged = releaseOf('0.9.0')

  mkdirSync(path.join(store.root, '0.9.0'))
  for (const [name, bytes] of Object.entries(bytesOf('0.9.0')))
    writeFileSync(path.join(store.root, '0.9.0', name), bytes)
  writeFileSync(path.join(store.root, 'state.json'), JSON.stringify({ installed: forged }))
  assert.throws(() => store.entry(), /not a signed release/u)

  writeFileSync(
    path.join(store.root, 'state.json'),
    JSON.stringify({
      installed: { ...releaseOf('0.2.0'), files: releaseOf('0.2.0').files.slice(1) },
    }),
  )
  assert.throws(() => store.entry(), /not a signed release/u)
})

test('a download larger than allowed stops while it is read', async () => {
  const site: Site = new Map()
  let pulled = 0
  const chunk = new Uint8Array(512)
  const store = new ComponentStore(SPEC, mkdtempSync(path.join(tmpdir(), 'mexerica-component-')), {
    publicKey: PUBLIC,
    base: BASE,
    fetch: async (url) => {
      if (!url.endsWith('/0.2.0/run.mjs')) return fetchOf(site)(url)

      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(0),
        body: new ReadableStream<Uint8Array>({
          pull: (controller) => {
            pulled++
            controller.enqueue(chunk)
          },
        }),
      }
    },
  })

  publish(site, '0.2.0')
  signedFeed(site, releaseOf('0.2.0'))
  await assert.rejects(store.install(), /too large/u)
  assert.ok(pulled <= 4)
  assert.equal(store.state().installed, undefined)
})

test('the Plugins page actions keep the installed version when the feed disappears', async (t) => {
  const site: Site = new Map()
  const store = storeOf(site)

  publish(site, '0.1.0')
  publish(site, '0.2.0')
  signedFeed(site, releaseOf('0.2.0'))
  t.mock.module('electron', {
    namedExports: { BrowserWindow: { getAllWindows: () => [] } },
  })
  t.mock.module('./whatsapp-bridge-component.ts', {
    namedExports: { whatsappBridgeStore: () => store },
  })
  const warn = mock.method(console, 'warn', () => {})

  t.after(() => warn.mock.restore())
  const { componentAction, checkComponents } = await import('./plugin-components-electron.ts')
  const [installed] = await componentAction('whatsapp-bridge', 'install')

  assert.equal(installed.installed, '0.2.0')
  assert.equal(installed.problem, undefined)

  site.delete(`${PATH}/latest.json`)
  site.delete(`${PATH}/latest.json.sig`)
  const [checked] = await checkComponents(true)

  assert.equal(checked.problem, 'download')
  assert.equal(checked.latest, '0.2.0')

  const [updated] = await componentAction('whatsapp-bridge', 'update')

  assert.equal(updated.problem, 'download')
  assert.equal(updated.installed, '0.2.0')
  assert.match(store.entry(), /0\.2\.0/u)

  await componentAction('whatsapp-bridge', 'uninstall')
  const [reinstalled] = await componentAction('whatsapp-bridge', 'install')

  assert.equal(reinstalled.problem, 'download')
  assert.equal(reinstalled.installed, undefined)
  assert.equal(existsSync(path.join(store.root, '0.1.0')), false)
})
