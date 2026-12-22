import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { createHelperWrapper, helperScriptPath } from './helper.ts'

const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..')

describe('the helper an agent runs', () => {
  it('is packaged where the app looks for it', () => {
    const { build } = JSON.parse(readFileSync(path.join(desktop, 'package.json'), 'utf8')) as {
      build: { extraResources: { from?: string; to?: string; filter?: string[] }[] }
    }
    const entry = build.extraResources.find((item) =>
      item.filter?.includes('mexerica-credential.cjs'),
    )

    assert.ok(entry)
    assert.ok(existsSync(path.join(desktop, entry.from ?? '', 'mexerica-credential.cjs')))
    const packaged = helperScriptPath(true, '/Resources', '/app')

    assert.equal(packaged, path.join('/Resources', entry.to ?? '', 'mexerica-credential.cjs'))
    assert.equal(
      helperScriptPath(false, '/Resources', desktop),
      path.join(desktop, entry.from ?? '', 'mexerica-credential.cjs'),
    )
  })

  it('is started through a wrapper that needs no Node on the PATH and holds no key', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mexerica-wrapper-'))
    const wrapper = createHelperWrapper(dir, "/opt/Mexerica App/mexerica's", '/res/helper.cjs')
    const text = readFileSync(wrapper, 'utf8')

    assert.ok(text.includes('ELECTRON_RUN_AS_NODE=1'))
    assert.ok(text.includes('/res/helper.cjs'))
    assert.ok(!/KEY|SOCKET/u.test(text))
    if (process.platform !== 'win32') assert.equal(statSync(wrapper).mode & 0o777, 0o700)
    rmSync(dir, { recursive: true, force: true })
  })

  it('runs the script with the arguments it was given, through a shell on Windows', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mexerica-wrapper-run-'))
    const script = path.join(dir, 'probe.cjs')

    writeFileSync(script, 'console.log(process.env.ELECTRON_RUN_AS_NODE, ...process.argv.slice(2))')
    const wrapper = createHelperWrapper(dir, process.execPath, script)
    const run = spawnSync(wrapper, ['status'], {
      encoding: 'utf8',
      shell: process.platform === 'win32',
    })

    assert.equal(run.stdout.trim(), '1 status')
    rmSync(dir, { recursive: true, force: true })
  })
})
