import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { findAgentCli } from '../local-runtime/agent-cli-find.ts'

import { extraAgentCliDirs } from './agent-cli-dirs.ts'

function tempHome(t: { after: (fn: () => void) => void }) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'mexerica-cli-dirs-'))

  t.after(() => rmSync(home, { recursive: true, force: true }))

  return home
}

test('the Node versions nvm keeps come newest first, after the other managers', (t) => {
  const home = tempHome(t)

  for (const version of ['v18.20.4', 'v22.11.0', 'v9.9.9', 'notes'])
    mkdirSync(path.join(home, '.nvm', 'versions', 'node', version, 'bin'), { recursive: true })
  const dirs = extraAgentCliDirs(home, { HOME: home }, 'darwin')
  const nvm = dirs.filter((dir) => dir.includes('.nvm'))

  assert.deepEqual(nvm, [
    path.join(home, '.nvm', 'versions', 'node', 'v22.11.0', 'bin'),
    path.join(home, '.nvm', 'versions', 'node', 'v18.20.4', 'bin'),
    path.join(home, '.nvm', 'versions', 'node', 'v9.9.9', 'bin'),
  ])
  assert.ok(dirs.includes(path.join(home, '.bun', 'bin')))
  assert.ok(dirs.includes(path.join(home, 'Library', 'pnpm')))
  assert.ok(dirs.includes(path.join(home, '.volta', 'bin')))
  assert.ok(dirs.indexOf(path.join(home, '.bun', 'bin')) < dirs.indexOf(nvm[0]))
})

test('pnpm and nvm follow their own variables, and Linux keeps pnpm under .local/share', (t) => {
  const home = tempHome(t)
  const linux = extraAgentCliDirs(home, { HOME: home }, 'linux')

  assert.ok(linux.includes(path.join(home, '.local', 'share', 'pnpm')))
  const custom = extraAgentCliDirs(
    home,
    { HOME: home, PNPM_HOME: '/opt/pnpm', NVM_BIN: '/opt/node/bin' },
    'darwin',
  )

  assert.equal(custom[0], '/opt/node/bin')
  assert.ok(custom.includes('/opt/pnpm'))
  assert.ok(!custom.includes(path.join(home, 'Library', 'pnpm')))
})

test('without nvm, nothing is listed for it and nothing throws', (t) => {
  const home = tempHome(t)

  assert.ok(extraAgentCliDirs(home, { HOME: home }, 'linux').every((dir) => !dir.includes('.nvm')))
})

test('Windows looks in pnpm, bun and Volta', (t) => {
  const home = tempHome(t)
  const local = path.join(home, 'AppData', 'Local')

  assert.deepEqual(extraAgentCliDirs(home, { USERPROFILE: home, LOCALAPPDATA: local }, 'win32'), [
    path.join(local, 'pnpm'),
    path.join(home, '.bun', 'bin'),
    path.join(local, 'Volta', 'bin'),
  ])
})

test(
  'a program installed with nvm is found when PATH does not have it',
  { skip: process.platform === 'win32' },
  (t) => {
    const home = tempHome(t)
    const bin = path.join(home, '.nvm', 'versions', 'node', 'v22.11.0', 'bin')
    const file = path.join(bin, 'mcode')

    mkdirSync(bin, { recursive: true })
    writeFileSync(file, '#!/bin/sh\n', { mode: 0o755 })

    assert.equal(findAgentCli('minimax', { HOME: home, PATH: '' }), file)
  },
)

test('PATH still wins over the extra folders', { skip: process.platform === 'win32' }, (t) => {
  const home = tempHome(t)
  const first = path.join(home, 'first')
  const bun = path.join(home, '.bun', 'bin')

  for (const dir of [first, bun]) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'opencode'), '#!/bin/sh\n', { mode: 0o755 })
  }

  assert.equal(findAgentCli('opencode', { HOME: home, PATH: first }), path.join(first, 'opencode'))
})
