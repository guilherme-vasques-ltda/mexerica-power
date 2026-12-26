// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { stageCuaDriver } from './prepare.mjs'

test(
  'Linux stages the executable and notices for the target, not the build host or a shell extension',
  { skip: process.platform === 'win32' },
  (t) => {
    const home = mkdtempSync(join(tmpdir(), 'cua-linux-'))
    const previous = process.env.HOME
    t.after(() => {
      if (previous === undefined) delete process.env.HOME
      else process.env.HOME = previous
      rmSync(home, { recursive: true, force: true })
    })
    process.env.HOME = home
    for (const [target, arch] of [
      ['linux-x64', 'x86_64'],
      ['linux-arm64', 'arm64'],
    ]) {
      const dir = join(home, '.cache', 'nuphos', `cua-driver-rs-0.86.0-linux-${arch}`)
      const out = join(home, target)
      mkdirSync(dir, { recursive: true })
      mkdirSync(out)
      for (const name of ['cua-driver', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'wayland-helper']) {
        writeFileSync(join(dir, name), arch)
      }
      stageCuaDriver(out, target)
      assert.deepEqual(readdirSync(out).sort(), [
        'cua-driver',
        'cua-driver-LICENSE',
        'cua-driver-THIRD_PARTY_NOTICES.md',
      ])
      assert.equal(readFileSync(join(out, 'cua-driver'), 'utf8'), arch)
      assert.ok(statSync(join(out, 'cua-driver')).mode & 0o111)
    }
  },
)
