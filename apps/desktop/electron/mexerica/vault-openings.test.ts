import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { vaultRequest } from '../main/local-runtime/vault-requests.ts'

import {
  VAULT_FILE_TTL_MS,
  dropExpiredVaultFiles,
  isOpenedVaultFile,
  maskVaultValues,
  vaultTempDir,
} from './vault-masks.ts'
import { removeLeftVaultFiles } from './vault-openings.ts'

import type { InstanceControllers } from '../main/local-runtime/instance-controllers.ts'

// Built at run time, so no scanner reads a key shape in this file.
const value = ['Hx2', 'Vn7Qk4', 'Zt9Lw3Ms', 'Gd5Rb8Yf', 'Jc1Pe'].join('')
const opening = () => randomBytes(16).toString('hex')
const vault = { owner: 'ana', item: 'BOAT_KEY' }

function computer(read: () => Promise<string> = async () => value) {
  const instances = { deps: { vault: { read, list: async () => ({}) } } }

  return async (method: 'vaultGet' | 'vaultRenew' | 'vaultClose', body: object) =>
    (await vaultRequest(instances as unknown as InstanceControllers, method, body, 'ana')) as {
      path: string
      openings: string[]
    }
}

test('each opening has a file of its own, and only the one taken back goes', async () => {
  const ask = computer()
  const [first, second] = [opening(), opening()]
  const one = await ask('vaultGet', { vault, opening: first })
  const two = await ask('vaultGet', { vault, opening: second })

  assert.notEqual(one.path, two.path)
  assert.equal(readFileSync(one.path, 'utf8'), value)
  if (process.platform !== 'win32') {
    assert.equal(statSync(one.path).mode & 0o777, 0o600)
    assert.equal(statSync(path.dirname(one.path)).mode & 0o777, 0o700)
  }
  assert.equal(isOpenedVaultFile(one.path), true)
  await ask('vaultClose', { openings: [first] })
  assert.equal(existsSync(path.dirname(one.path)), false)
  assert.equal(existsSync(two.path), true)
  // The value is still known, so it stays masked.
  assert.equal(maskVaultValues(`x ${value}`), 'x [vault:BOAT_KEY]')
  await ask('vaultClose', { openings: [second, opening()] })
  assert.equal(existsSync(two.path), false)
})

test('a value that is read after its opening was taken back is never written', async () => {
  let answer = (_: string) => {}
  const ask = computer(
    () =>
      new Promise((resolve) => {
        answer = resolve
      }),
  )
  const late = opening()
  const asked = ask('vaultGet', { vault, opening: late })

  await ask('vaultClose', { openings: [late] })
  answer(value)
  await assert.rejects(asked, /is over/u)
  assert.equal(existsSync(path.join(vaultTempDir(), late)), false)
})

test('an opening is a number in one shape only', async () => {
  const ask = computer()

  for (const bad of ['../x', '', 'a'.repeat(31), `${'a'.repeat(31)}/`, 'A'.repeat(32), 7, null]) {
    await assert.rejects(ask('vaultGet', { vault, opening: bad }), /Invalid Vault opening/u)
    await assert.rejects(ask('vaultClose', { openings: [bad] }), /Invalid Vault opening/u)
  }
  await assert.rejects(ask('vaultClose', {}), /Invalid Vault opening/u)
})

test('a renewed opening lasts past 10 minutes, and one left alone does not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const ask = computer()
  const [kept, left] = [opening(), opening()]
  const { path: file } = await ask('vaultGet', { vault, opening: kept })
  const other = await ask('vaultGet', { vault, opening: left })

  for (let minute = 2; minute <= 30; minute += 2) {
    t.mock.timers.tick(2 * 60_000)
    assert.deepEqual((await ask('vaultRenew', { openings: [kept] })).openings, [kept])
  }
  assert.equal(existsSync(file), true)
  assert.equal(existsSync(other.path), false)
  t.mock.timers.tick(VAULT_FILE_TTL_MS)
  assert.equal(existsSync(file), false)
  assert.deepEqual((await ask('vaultRenew', { openings: [kept] })).openings, [])
})

test('what ran out while the computer slept goes by the clock, though no timer ran', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const ask = computer()
  const asleep = opening()
  const { path: file } = await ask('vaultGet', { vault, opening: asleep })

  t.mock.timers.setTime(Date.now() + VAULT_FILE_TTL_MS - 1)
  dropExpiredVaultFiles()
  assert.equal(existsSync(file), true)
  t.mock.timers.setTime(Date.now() + 1)
  // Not brought back to life by a renewal that arrives first.
  assert.deepEqual((await ask('vaultRenew', { openings: [asleep] })).openings, [])
  assert.equal(existsSync(file), false)
})

test('a server from before openings gets a file that still goes after a while', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { path: file } = await computer()('vaultGet', { vault })

  assert.equal(path.dirname(file), vaultTempDir())
  t.mock.timers.tick(VAULT_FILE_TTL_MS)
  assert.equal(existsSync(file), false)
})

test('two people with an item of the same name are both masked', async () => {
  const other = ['Kq6', 'Tb1Xv8', 'Nf4Hs7Wd', 'Lz2Ug9Cr'].join('')

  await computer()('vaultGet', { vault, opening: opening() })
  await computer(async () => other)('vaultGet', {
    vault: { ...vault, owner: 'bruno' },
    opening: opening(),
  })
  assert.equal(maskVaultValues(`${value} ${other}`), '[vault:BOAT_KEY] [vault:BOAT_KEY]')
})

test('what a killed app left goes at start, and another running app keeps its own', async (t) => {
  const gone = spawnSync(process.execPath, ['-e', '']).pid
  const made = [`mexerica-vault-${String(gone)}-`, `mexerica-vault-${String(process.ppid)}-`].map(
    (prefix) => mkdtempSync(path.join(os.tmpdir(), prefix)),
  )
  const [dead, alive] = made as [string, string]

  t.after(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true })
  })
  const [fresh, stale, closing] = [opening(), opening(), opening()]

  for (const [dir, name] of [
    [dead, fresh],
    [alive, fresh],
    [alive, stale],
    [alive, closing],
  ] as const) {
    mkdirSync(path.join(dir, name))
    writeFileSync(path.join(dir, name, 'ana.BOAT_KEY'), value)
  }
  const old = (Date.now() - VAULT_FILE_TTL_MS - 1_000) / 1000

  writeFileSync(path.join(alive, 'masks.json'), '{}')
  utimesSync(path.join(alive, 'masks.json'), old, old)
  utimesSync(path.join(alive, stale), old, old)
  removeLeftVaultFiles()
  assert.equal(existsSync(dead), false)
  assert.deepEqual(readdirSync(alive).sort(), [fresh, closing, 'masks.json'].sort())
  // Taken back by the server, whichever app opened it.
  await computer()('vaultClose', { openings: [closing] })
  assert.deepEqual(readdirSync(alive).sort(), [fresh, 'masks.json'].sort())
})
