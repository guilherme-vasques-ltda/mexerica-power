import assert from 'node:assert/strict'
import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { eraseOtherOwners, listVaults, oldestTurn, sweepVault } from './retention.ts'
import { blobPath, copyIn } from './store.ts'
import { sandbox } from './test-helpers.ts'

import type { CheckpointRecord } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
const now = 100 * DAY

function record(id: string, endedAt: number, before: string | null): CheckpointRecord {
  return {
    v: 1,
    id,
    teamId: 't',
    sessionId: 's',
    turnKey: id,
    startedAt: endedAt,
    endedAt,
    flags: [],
    files: [
      { rel: 'a.txt', change: 'modified', before, after: null, size: 1, mode: 0o644, skip: null },
    ],
    more: 0,
    dirs: {},
    restored: [],
  }
}

async function vaultWith(box: ReturnType<typeof sandbox>, usedAt: number) {
  mkdirSync(path.join(box.vault, 'turns'), { recursive: true })
  writeFileSync(path.join(box.vault, 'root.json'), JSON.stringify({ v: 1, usedAt }))
  const kept = await copyIn(box.vault, box.write('a.txt', 'kept'), 100)
  const old = await copyIn(box.vault, box.write('b.txt', 'old'), 100)
  const loose = await copyIn(box.vault, box.write('c.txt', 'loose'), 100)

  assert.ok('hash' in kept && 'hash' in old && 'hash' in loose)
  writeFileSync(
    path.join(box.vault, 'turns', 'new.json'),
    JSON.stringify(record('new', now - DAY, kept.hash)),
  )
  writeFileSync(
    path.join(box.vault, 'turns', 'old.json'),
    JSON.stringify(record('old', now - 8 * DAY, old.hash)),
  )
  const past = (now - 2 * 60 * 60 * 1000) / 1000

  for (const hash of [kept.hash, old.hash, loose.hash])
    utimesSync(blobPath(box.vault, hash), past, past)

  return { kept: kept.hash, old: old.hash, loose: loose.hash }
}

test('a round goes after 7 days, and with it the copies nothing else names', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const hashes = await vaultWith(box, now - DAY)

  await sweepVault({ base: box.base, vault: box.vault, now })
  assert.equal(existsSync(path.join(box.vault, 'turns', 'old.json')), false)
  assert.equal(existsSync(path.join(box.vault, 'turns', 'new.json')), true)
  assert.equal(existsSync(blobPath(box.vault, hashes.kept)), true)
  assert.equal(existsSync(blobPath(box.vault, hashes.old)), false)
  assert.equal(existsSync(blobPath(box.vault, hashes.loose)), false)
})

test('a copy younger than an hour stays even if no round names it yet', async (t) => {
  const box = sandbox()

  t.after(box.done)
  mkdirSync(box.vault, { recursive: true })
  writeFileSync(path.join(box.vault, 'root.json'), JSON.stringify({ v: 1, usedAt: Date.now() }))
  const fresh = await copyIn(box.vault, box.write('a.txt', 'fresh'), 100)

  assert.ok('hash' in fresh)
  await sweepVault({ base: box.base, vault: box.vault, now: Date.now() })
  assert.equal(existsSync(blobPath(box.vault, fresh.hash)), true)
})

test('a folder not used for 7 days loses its whole vault', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await vaultWith(box, now - 8 * DAY)
  assert.equal(await sweepVault({ base: box.base, vault: box.vault, now }), 0)
  assert.equal(existsSync(box.vault), false)
})

test('the oldest round is found across vaults, and other accounts are erased', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await vaultWith(box, now)
  const other = path.join(box.base, 'c'.repeat(32), 'd'.repeat(32))

  mkdirSync(other, { recursive: true })
  assert.equal((await listVaults(box.base)).length, 2)
  assert.equal((await oldestTurn(box.base))?.endedAt, now - 8 * DAY)
  mkdirSync(path.join(box.base, 'not-an-owner'))
  await eraseOtherOwners(box.base, 'a'.repeat(32))
  assert.equal(existsSync(other), false)
  assert.equal(existsSync(box.vault), true)
  assert.equal(existsSync(path.join(box.base, 'not-an-owner')), true)
})
