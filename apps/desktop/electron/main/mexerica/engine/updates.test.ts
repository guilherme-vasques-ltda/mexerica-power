import assert from 'node:assert/strict'
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { engineVersion, updateEngine } from '../../../mexerica/engine-update-run.ts'
import { EngineUpdates } from '../../../mexerica/engine-updates.ts'
import { findAgentCli } from '../../local-runtime/agent-cli-find.ts'
import { installAgentCli } from '../../local-runtime/agent-cli-install.ts'
import { probeAgentCli } from '../../local-runtime/agent-cli.ts'

import { reserveEngine, requireExternal } from './external.ts'
import { engineProvider } from './inventory.ts'

import type { LocalAgentProvider } from '../../local-runtime/providers.ts'

test('timer and retry only ever inspect external providers', async () => {
  const calls: string[] = []
  const embedded = engineProvider as LocalAgentProvider
  const timer = new EngineUpdates({
    installed: async () => [{ provider: embedded, name: 'Engine', mode: 'reinstall' }],
    busy: async () => false,
    version: async (provider) => {
      calls.push(provider)

      return '2'
    },
    update: async (provider) => {
      calls.push(provider)
    },
    now: () => 10_000_000,
    load: () => ({ enabled: true, engines: { [embedded]: { name: 'Engine' } } }),
    save() {
      /* In memory only. */
    },
    fail() {
      /* Rejected aliases are expected. */
    },
    changed() {
      /* No renderer. */
    },
  })

  timer.start()
  await timer.tick()
  timer.retry(embedded)
  await timer.tick()
  assert.deepEqual(calls, [])
  assert.deepEqual(timer.state().engines, [])
})

test(
  'discovery and reinstall recheck aliases of the app package',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = mkdtempSync(path.join(tmpdir(), 'engine-'))
    const pkg = path.join(root, 'included')
    const bin = path.join(root, '.local', 'bin')
    const env = { HOME: root, PATH: bin }
    const file = reserveEngine(pkg)

    t.after(() => rmSync(root, { recursive: true, force: true }))
    mkdirSync(pkg)
    mkdirSync(bin, { recursive: true })
    const log = path.join(root, 'calls')
    const cli = path.join(bin, 'opencode')
    const pi = path.join(bin, 'pi')
    const npm = path.join(bin, 'npm')
    const bytes = '#!/bin/sh\nexit 97\n'

    writeFileSync(file, bytes, { mode: 0o500 })
    writeFileSync(cli, `#!/bin/sh\necho "$0 $*" >> "${log}"\necho 2.5.1\n`, { mode: 0o700 })
    writeFileSync(npm, `#!/bin/sh\necho "$0 $*" >> "${log}"\n`, { mode: 0o700 })
    writeFileSync(pi, `#!/bin/sh\necho "$0 $*" >> "${log}"\necho 1.9.0\n`, { mode: 0o700 })
    assert.equal(await engineVersion('opencode', env), '2.5.1')
    let now = 10_000_000
    const timer = new EngineUpdates({
      installed: async () => [
        { provider: 'opencode', name: 'OpenCode', mode: 'self' },
        { provider: 'pi', name: 'Pi', mode: 'reinstall' },
      ],
      busy: async () => false,
      now: () => now,
      load: () => ({ enabled: true }),
      save() {
        /* In memory only. */
      },
      changed() {
        /* No renderer. */
      },
      fail() {
        /* Rejected aliases are expected. */
      },
      version: (provider) => engineVersion(provider, env),
      update: (provider, mode) => updateEngine(provider, mode, env),
    })

    timer.start()
    await timer.tick()
    assert.equal(readFileSync(file, 'utf8'), bytes)
    assert.ok(readFileSync(log, 'utf8').includes(`${cli} upgrade`))
    assert.ok(readFileSync(log, 'utf8').includes(`${npm} install -g`))
    const original = readFileSync(log, 'utf8')

    rmSync(cli)
    rmSync(pi)
    symlinkSync(path.relative(bin, file), cli)
    linkSync(file, pi)
    assert.throws(() => findAgentCli('pi', env), /verify/)
    const refused = await probeAgentCli('pi', env, root)

    assert.ok(!refused.installed && refused.error)
    await assert.rejects(updateEngine('opencode', 'self', env), /verify/)
    await assert.rejects(installAgentCli('pi', env), /verify/)
    timer.retry('opencode')
    await timer.tick()
    now += 7 * 3600_000
    await timer.tick()
    assert.equal(readFileSync(file, 'utf8'), bytes)
    assert.equal(readFileSync(log, 'utf8'), original)
    const link = path.join(root, 'linked')

    symlinkSync(pkg, link, 'dir')
    assert.throws(() => requireExternal('pi', path.join(link, 'new-file')), /verify/)
    const modules = path.join(bin, 'node_modules')

    const shim = path.join(bin, 'pi.cmd')

    writeFileSync(shim, '@echo off')
    assert.throws(() => requireExternal('pi', shim), /verify/)
    writeFileSync(shim, '@echo off\n"%dp0%\\node_modules\\core.mjs" %*')
    assert.doesNotThrow(() => requireExternal('pi', shim))
    symlinkSync(pkg, modules, 'dir')
    assert.throws(() => requireExternal('pi', shim), /verify/)
    assert.throws(() => requireExternal('pi', path.join(root, 'pi.lnk')), /verify/)
    assert.doesNotThrow(() => requireExternal('pi', `${pkg}-external`))
  },
)

test('installer paths, hard links and directory junctions cannot redirect an external update', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'Instalação local - '))
  const dir = path.join(root, 'resources', 'mexerica-engine')
  const file = reserveEngine(dir)
  const alias = path.join(root, 'alias')
  const launcher = path.join(root, 'pi.cmd')
  const other = path.join(root, 'pi.exe')
  const backup = path.join(root, 'original')

  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, 'included')
  writeFileSync(other, 'external')
  linkSync(file, backup)
  symlinkSync(dir, alias, process.platform === 'win32' ? 'junction' : 'dir')
  symlinkSync(
    dir,
    path.join(root, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  writeFileSync(launcher, '@echo off\r\n"%dp0%\\node_modules\\core.mjs" %*')
  for (const provider of ['pi', 'opencode']) {
    assert.doesNotThrow(() => requireExternal(provider, other))
    for (const dest of [
      backup,
      launcher,
      path.join(alias, 'core.mjs'),
      path.join(root, 'agent.lnk'),
    ])
      assert.throws(() => requireExternal(provider, dest), /external runtime/)
  }
  assert.equal(readFileSync(file, 'utf8'), 'included')
})
