import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { before, mock, test } from 'node:test'

const id = 'a'.repeat(32)
const manifest = { name: 'Reader', version: '1.0', host_permissions: ['https://example.test/*'] }
const app = new EventEmitter()
const legacy = { storagePath: 'legacy' }
const defaultSession = { storagePath: 'default' }
const confirmed = mock.fn(async () => true)
const checks = mock.fn(async (root: string, extensionId: string, version: string) =>
  path.join(root, extensionId, version),
)
let hosts: typeof import('../host.ts')

class FakeHost {
  ctx = { router: { handlers: new Map(), handle: mock.fn(), addListener: mock.fn() } }
  api = { browserAction: { getState: mock.fn(), activateClick: mock.fn(), observers: new Set() } }
}

before(async () => {
  mock.module('electron', {
    namedExports: {
      app,
      net: {},
      session: { defaultSession, fromPartition: () => legacy },
      webContents: { getAllWebContents: () => [] },
      BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
    },
  })
  mock.module('electron-chrome-extensions', {
    namedExports: { ElectronChromeExtensions: FakeHost },
  })
  mock.module('../../../app-dialog.ts', { namedExports: { showAppDialog: confirmed } })
  mock.module('../../../../src/mexerica/brand.ts', {
    namedExports: { brandText: (text: string) => text },
  })
  const store = await import('../store.ts')

  mock.module('../store.ts', { namedExports: { ...store, checkInstalled: checks } })
  hosts = await import('../host.ts')
})

function browser(storagePath: string | null) {
  const extension = { id, name: manifest.name, version: manifest.version, manifest }
  let active = false
  const extensions = Object.assign(new EventEmitter(), {
    getAllExtensions: () => (active ? [extension] : []),
    getExtension: () => (active ? extension : null),
    loadExtension: async () => {
      active = true

      return extension
    },
    removeExtension: () => {
      active = false
    },
  })

  return {
    storagePath,
    extensions,
    serviceWorkers: new EventEmitter(),
  } as unknown as Electron.Session
}

async function setup(storagePath: string) {
  const root = path.join(storagePath, 'mexerica-extensions')
  const record = { manifest: Buffer.from(JSON.stringify(manifest)).toString('base64') }

  await mkdir(path.join(root, id, manifest.version), { recursive: true })
  await writeFile(path.join(root, id, '1.0.json'), JSON.stringify(record))

  return root
}

test('work hosts reject ephemeral and reserved sessions, and never register a fallback', async () => {
  for (const invalid of [
    browser(null),
    legacy as Electron.Session,
    defaultSession as Electron.Session,
  ]) {
    await assert.rejects(hosts.initProfileExtensions(invalid, 'work'))
    assert.equal(hosts.extensionHost(invalid), undefined)
  }
})

test('the same extension can be pinned and turned off in one profile through a restart', async (context) => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'mex-ext-'))
  const home = path.join(temp, 'home')
  const work = path.join(temp, 'work')
  const first = browser(home)
  const second = browser(work)
  const restarted = browser(home)

  context.after(async () => {
    for (const session of [first, second, restarted]) await hosts.removeProfileExtensions(session)
    await rm(temp, { recursive: true, force: true })
  })

  const personalRoot = await setup(home)
  const workRoot = await setup(work)

  await Promise.all([
    hosts.initProfileExtensions(first, 'a'),
    hosts.initProfileExtensions(first, 'a'),
    hosts.initProfileExtensions(second, 'b'),
  ])
  await assert.rejects(hosts.initProfileExtensions(first, 'b'))
  const a = hosts.extensionHost(first)?.manager
  const b = hosts.extensionHost(second)?.manager

  assert.ok(a && b)
  assert.notEqual(a, b)
  assert.equal(checks.mock.callCount(), 2)
  await a.setPinned(id, true)
  await a.setEnabled(id, false)
  assert.equal(first.extensions.getExtension(id), null)
  assert.equal(a.inactive.get(id)?.name, 'Reader')
  assert.equal(second.extensions.getExtension(id)?.name, 'Reader')
  assert.equal(b.pinned.size, 0)
  assert.deepEqual(JSON.parse(await readFile(path.join(personalRoot, 'pinned.json'), 'utf8')), [id])
  await hosts.initProfileExtensions(restarted, 'a')
  const restored = hosts.extensionHost(restarted)?.manager

  assert.ok(restored)
  assert.equal(restarted.extensions.getExtension(id), null)
  assert.equal(checks.mock.callCount(), 2)
  assert.ok(restored.pinned.has(id))
  assert.equal(restored.inactive.get(id)?.name, 'Reader')
  assert.deepEqual(restored.inactive.get(id)?.sites, manifest.host_permissions)
  await restored.setEnabled(id, true)
  assert.equal(checks.mock.callCount(), 3)
  assert.equal(restarted.extensions.getExtension(id)?.name, 'Reader')
  assert.equal(restored.inactive.size, 0)
  await restored.remove(id)
  assert.equal(confirmed.mock.callCount(), 1)
  assert.equal(restarted.extensions.getExtension(id), null)
  assert.ok(await readFile(path.join(workRoot, id, '1.0.json')))
  assert.equal(second.extensions.getExtension(id)?.name, 'Reader')
  await hosts.removeProfileExtensions(second)
  assert.equal(hosts.extensionHost(second), undefined)
  assert.equal(second.extensions.getExtension(id), null)
  await assert.rejects(readFile(path.join(workRoot, id, '1.0.json')), { code: 'ENOENT' })
  await assert.rejects(b.setPinned(id, true))
})
