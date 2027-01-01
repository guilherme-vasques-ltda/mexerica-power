import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { engineMode } from '../../mexerica/engine-update-mode.ts'
import { bundledCli, bundledFirst } from '../local-runtime/agent-cli-find.ts'
import { probeAgentCli } from '../local-runtime/agent-cli.ts'

import { hasBundledPi, includeBundledPi, preferBundledPi } from './bundled-pi.ts'

test('once it is on, the Pi in the app runs before the computer’s own, with no Node on the PATH', async (t) => {
  // A Windows user's own folder can carry accents and spaces.
  const root = mkdtempSync(path.join(os.tmpdir(), 'pi João '))
  const bundle = path.join(root, 'bundle')
  const entry = path.join(bundle, 'adapters', 'pi', 'pi', 'dist', 'bundle')
  const bin = path.join(root, 'bin-of-person')

  t.after(() => {
    delete bundledCli.pi
    bundledFirst.pi = false
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(entry, { recursive: true })
  mkdirSync(bin)
  writeFileSync(path.join(entry, 'package.json'), '{"type":"module"}')
  writeFileSync(path.join(entry, 'cli.js'), "console.log('1.12.0')")
  const own = path.join(bin, process.platform === 'win32' ? 'pi.cmd' : 'pi')

  writeFileSync(own, process.platform === 'win32' ? '@echo 0.9.0\r\n' : '#!/bin/sh\necho 0.9.0\n')
  chmodSync(own, 0o755)
  const env = {
    PATH: [bin, '/usr/bin', '/bin', path.join(process.env.SystemRoot ?? '', 'System32')].join(
      path.delimiter,
    ),
    HOME: root,
    USERPROFILE: root,
    SystemRoot: process.env.SystemRoot,
    ComSpec: process.env.ComSpec,
  }
  const probe = () => probeAgentCli('pi', env, path.join(root, 'pi-home'))

  assert.partialDeepStrictEqual(await probe(), { installed: true, version: '0.9.0' })
  includeBundledPi(path.join(root, 'nothing here'), path.join(root, 'data'))
  assert.partialDeepStrictEqual(await probe(), { installed: true, version: '0.9.0' })
  preferBundledPi(true)
  assert.partialDeepStrictEqual(await probe(), { installed: true, version: '0.9.0' })
  preferBundledPi(false)
  includeBundledPi(bundle, path.join(root, 'data'))
  assert.partialDeepStrictEqual(await probe(), { installed: true, version: '0.9.0' })
  assert.equal(hasBundledPi(), false)
  preferBundledPi(true)
  const cli = await probe()

  assert.partialDeepStrictEqual(cli, { installed: true, version: '1.12.0', bundled: true })
  assert.equal(cli.installed && engineMode('pi', cli.path, env), 'manual')

  // Off again, and after a restart: the person's own runs, and the app's only where there is no other.
  preferBundledPi(false)
  assert.partialDeepStrictEqual(await probe(), { installed: true, version: '0.9.0' })
  includeBundledPi(bundle, path.join(root, 'data'))
  assert.partialDeepStrictEqual(await probe(), { installed: true, version: '0.9.0' })
  rmSync(own)
  assert.partialDeepStrictEqual(await probe(), { installed: true, version: '1.12.0' })
})
