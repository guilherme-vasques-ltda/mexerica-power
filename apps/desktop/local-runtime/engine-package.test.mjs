import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'

import { Arch } from 'electron-builder'

import builder from '../../../brand/desktop-builder.mjs'
import { requireExternal, reserveEngine } from '../electron/main/mexerica/engine/external.ts'
import {
  enginePackage,
  engineProvider,
  engineVersion,
} from '../electron/main/mexerica/engine/inventory.ts'
import { engineDirectory } from '../electron/main/mexerica/engine/location.ts'
import { digestOf, ENGINE_SOURCES, stagedStamp } from './bundle-stamp.mjs'
import { checked, license, sourceFile } from './mexerica/engine/archives.mjs'
import { stringifyQuery } from './mexerica/engine/query.mjs'

const core = Buffer.from('mock module')
const notices = Buffer.from('mock notices')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

mock.module('../electron/main/mexerica/engine/inventory.ts', {
  namedExports: {
    engineProvider,
    engineVersion,
    enginePackage: { ...enginePackage, sha256: sha256(core), noticesSha256: sha256(notices) },
  },
})
const runtimeAdded = []

mock.module('./mexerica/windows-runtime.mjs', {
  namedExports: { addWindowsRuntime: (...args) => runtimeAdded.push(args) },
})
const { verifiedProgram } = await import('../electron/main/mexerica/engine/profile.ts')
const { checkDesktopEngine } = await import('./mexerica/engine/mac.mjs')

function scratch(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'área do motor - '))

  t.after(() => rmSync(dir, { recursive: true, force: true }))

  return dir
}

test('only the six packaged targets select app resources even with development overrides', (t) => {
  const resources = scratch(t)
  const app = { isPackaged: true, getAppPath: () => assert.fail() }

  for (const target of [
    'darwin-arm64',
    'darwin-x64',
    'linux-x64',
    'linux-arm64',
    'win32-x64',
    'win32-arm64',
  ])
    assert.equal(
      engineDirectory(app, resources, true, target),
      path.join(resources, engineProvider),
    )
  for (const target of ['darwin-ia32', 'linux-arm', 'linux-x64-musl', 'win32-ia32', 'freebsd-x64'])
    assert.equal(engineDirectory(app, resources, true, target), undefined)
  const dev = { isPackaged: false, getAppPath: () => 'app' }

  assert.equal(engineDirectory(dev, resources, false), undefined)
  assert.equal(
    engineDirectory(dev, resources, true),
    path.join('app', 'node_modules', '.cache', engineProvider),
  )
})

test('each desktop bundle stamp tracks pins and build inputs', (t) => {
  const dir = path.join(scratch(t), 'apps', 'desktop', 'local-runtime')

  for (const file of ENGINE_SOURCES) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), 'initial')
  }
  assert.ok(digestOf(ENGINE_SOURCES))
  assert.ok(stagedStamp().includes(digestOf(ENGINE_SOURCES)))
  for (const file of ENGINE_SOURCES) {
    const before = digestOf(ENGINE_SOURCES, dir)

    writeFileSync(path.join(dir, file), 'changed')
    assert.notEqual(digestOf(ENGINE_SOURCES, dir), before)
  }
})

test('a changed archive or unapproved source cannot enter the build', () => {
  assert.throws(() => checked(core, sha256(notices)), /SHA-256/)
  const files = ['LICENSE']

  for (const file of ['package.json', 'LICENSE', 'dist/index.mjs'])
    assert.ok(sourceFile('package/' + file, files))
  for (const file of [
    '../x.js',
    'src/x.ts',
    'dist/.',
    'internal/qs/stringify.mjs',
    '_vendor/zod-to-json-schema/index.mjs',
    'a\\b.js',
    'b*.js',
    'a/../x.js',
  ])
    assert.equal(sourceFile('package/' + file, files), false)
  assert.equal(sourceFile('other/index.js', files), false)
  const license = 'src/_vendor/partial-json-parser/LICENSE'
  assert.ok(sourceFile('package/' + license, [license], 'openai'))
  assert.equal(
    sourceFile('package/_vendor/partial-json-parser/parser.mjs', files, '@anthropic-ai/sdk'),
    false,
  )
  assert.equal(stringifyQuery({}), '')
  assert.equal(stringifyQuery({ beta: 'true' }), 'beta=true')
  assert.throws(() => stringifyQuery({ unrelated: 'true' }))
})

test('the licenses kept in the repository match the pins without a download', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected download'))
  const { version, creditsSha256 } = enginePackage.rolldown
  const pi = ['earendil-works/pi', engineVersion, 'LICENSE']

  await license(...pi, enginePackage.piLicenseSha256)
  await license('rolldown/rolldown', version, 'THIRD-PARTY-LICENSE', creditsSha256)
  await assert.rejects(license(...pi, creditsSha256), /SHA-256/)
  await assert.rejects(
    license('earendil-works/pi', '0.0.0', 'LICENSE', enginePackage.piLicenseSha256),
    /licenses\/pi-0\.0\.0-LICENSE\. Add it from https:\/\/\S+\/earendil-works\/pi\/v0\.0\.0\/LICENSE$/,
  )
})

test(
  'ShipIt can update both verified Mac resources without changing the cache',
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const resources = scratch(t)
    const dir = path.join(resources, engineProvider)
    const file = path.join(dir, enginePackage.file)
    const notice = path.join(dir, enginePackage.notices)
    const pack = () =>
      builder.afterPack({
        electronPlatformName: 'darwin',
        packager: { getResourcesDir: () => resources },
      })

    mkdirSync(dir)
    writeFileSync(file, core, { mode: 0o444 })
    writeFileSync(notice, 'changed', { mode: 0o444 })
    await assert.rejects(pack(), /SHA-256/)
    assert.equal(lstatSync(file).mode & 0o777, 0o444)
    rmSync(notice)
    writeFileSync(notice, notices, { mode: 0o444 })
    await pack()
    for (const target of [file, notice]) assert.equal(lstatSync(target).mode & 0o777, 0o644)
    checkDesktopEngine(resources, 'darwin')
    for (const platform of [undefined, 'linux', 'win32'])
      assert.throws(() => checkDesktopEngine(resources, platform), /read-only/)
    for (const mode of [0o666, 0o755]) {
      chmodSync(file, mode)
      assert.throws(() => checkDesktopEngine(resources, 'darwin'))
    }
  },
)

for (const [platform, config] of [
  ['darwin', builder.mac],
  ['linux', builder.linux],
  ['win32', builder.win],
]) {
  test('the builder checks the copied module and notices on ' + platform, async (t) => {
    assert.deepEqual(
      config.extraResources.find((rule) => rule.to === engineProvider),
      {
        from: 'build/local-runtime/.cache/' + engineProvider,
        to: engineProvider,
        filter: [enginePackage.file, enginePackage.notices],
      },
    )
    const resources = scratch(t)
    const dir = path.join(resources, engineProvider)
    const file = path.join(dir, enginePackage.file)
    const notice = path.join(dir, enginePackage.notices)
    const pack = () =>
      builder.afterPack({
        electronPlatformName: platform,
        arch: Arch.x64,
        packager: { getResourcesDir: () => resources },
      })

    await assert.rejects(pack(), /--desktop-engine/)
    mkdirSync(dir)
    writeFileSync(file, core, { mode: 0o400 })
    await assert.rejects(pack())
    writeFileSync(notice, notices, { mode: 0o400 })
    if (platform === 'linux') {
      if (process.platform !== 'win32') await assert.rejects(pack(), /readable/)
      chmodSync(file, 0o444)
      chmodSync(notice, 0o444)
    }
    await pack()
    assert.deepEqual(runtimeAdded, platform === 'win32' ? [[resources, Arch.x64]] : [])
    assert.deepEqual(verifiedProgram(file), core)
    if (process.platform !== 'win32') {
      const original = path.join(resources, 'outside')

      renameSync(file, original)
      for (const link of [linkSync, symlinkSync]) {
        link(original, file)
        await assert.rejects(pack(), /standalone/)
        rmSync(file)
      }
      renameSync(original, file)
    }
    for (const target of [notice, file]) {
      const original = target === file ? core : notices

      chmodSync(target, 0o600)
      await assert.rejects(pack())
      writeFileSync(target, 'changed')
      chmodSync(target, 0o444)
      await assert.rejects(pack(), /SHA-256/)
      if (target === file) assert.throws(() => verifiedProgram(file), /verified/)
      chmodSync(target, 0o600)
      writeFileSync(target, original)
      chmodSync(target, 0o444)
    }
    writeFileSync(path.join(dir, 'unlisted'), '')
    await assert.rejects(pack())
  })

  test('Desktop reuses only a verified ' + platform + ' module across architectures', async (t) => {
    const projectDir = scratch(t)
    const cache = path.join(projectDir, 'build/local-runtime/.cache')
    const dir = path.join(cache, engineProvider)
    const stage = (arch) =>
      builder.beforePack({ electronPlatformName: platform, arch, packager: { projectDir } })

    await assert.rejects(stage(Arch.ia32), /Unsupported/)
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(cache, engineProvider + '.stamp'), digestOf(ENGINE_SOURCES))
    writeFileSync(path.join(dir, enginePackage.file), core, { mode: 0o400 })
    writeFileSync(path.join(dir, enginePackage.notices), notices, { mode: 0o400 })
    t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected download'))
    await stage(Arch.arm64)
    await stage(Arch.x64)
    rmSync(path.join(dir, enginePackage.file))
    writeFileSync(path.join(dir, enginePackage.file), 'changed', { mode: 0o400 })
    await assert.rejects(stage(Arch.x64), /SHA-256/)
    rmSync(dir, { recursive: true })
    await assert.rejects(stage(Arch.arm64), /mexerica-engine\.stamp.*--desktop-engine/)
  })
}

test(
  'reserving the app does not block unrelated external runtimes',
  { skip: process.platform === 'win32' },
  (t) => {
    const root = scratch(t)
    const dir = path.join(root, 'Example.app/Contents/Resources', engineProvider)
    const file = reserveEngine(dir)
    const bin = path.join(root, '.local/bin')

    mkdirSync(bin, { recursive: true })
    for (const name of ['pi', 'opencode', 'claude', 'codex']) {
      const external = path.join(bin, name)
      writeFileSync(external, 'external')
      symlinkSync(external, external + '-link')
      requireExternal(name, external, external + '-link')
    }
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, core)
    const alias = path.join(bin, 'alias')
    symlinkSync(file, alias)
    for (const name of ['pi', 'opencode', 'claude', 'codex']) {
      const external = path.join(bin, name)
      requireExternal(name, external, external + '-link')
      assert.throws(() => requireExternal(name, alias), /external runtime/)
    }
  },
)

test('the installed engine directory cannot point to another profile', (t) => {
  const resources = scratch(t)
  const other = scratch(t)

  writeFileSync(path.join(other, enginePackage.file), core, { mode: 0o400 })
  symlinkSync(
    other,
    path.join(resources, engineProvider),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  assert.throws(
    () => verifiedProgram(path.join(resources, engineProvider, enginePackage.file)),
    /verified/,
  )
})

test(
  'the agent archive includes separate read-only files for each Linux target',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { stageAgentEngine } = await import('./mexerica/engine/agent.mjs')
    const cache = scratch(t)
    const dir = path.join(cache, engineProvider)

    mkdirSync(dir)
    writeFileSync(path.join(dir, enginePackage.file), core, { mode: 0o400 })
    writeFileSync(path.join(dir, enginePackage.notices), notices, { mode: 0o400 })
    assert.throws(() => stageAgentEngine(cache, scratch(t), 'darwin-x64'))
    for (const target of ['linux-arm64', 'linux-x64']) {
      const out = scratch(t)

      stageAgentEngine(cache, out, target)
      const inventory = JSON.parse(readFileSync(path.join(out, 'engine-inventory.json'), 'utf8'))

      assert.equal(inventory.target, target)
      assert.equal(inventory.sha256, sha256(core))
      assert.deepEqual(verifiedProgram(path.join(out, engineProvider, inventory.file)), core)
      assert.throws(() => stageAgentEngine(cache, out, target))
    }
  },
)
