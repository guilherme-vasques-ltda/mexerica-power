import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { linkSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { begin, end, erase } from './engine.ts'
import { LIMITS } from './limits.ts'
import { hasBlob } from './store.ts'
import { sandbox } from './test-helpers.ts'

import type { CheckpointRecord } from './types.ts'

const turn = { teamId: 'team-1', sessionId: 'conversation-1', turnKey: 'request-1' }
const plenty = { free: () => Promise.resolve(Number.MAX_SAFE_INTEGER) }
const open = () => new AbortController().signal

async function round(
  box: ReturnType<typeof sandbox>,
  work: () => void,
  deps = {},
  signal = open(),
) {
  const budget = { totalUsed: 0 }
  const begun = await begin(box.folder, [box.base], budget, signal, { ...plenty, ...deps })

  work()

  return end(box.folder, [box.base], budget, { begun, turn, flags: [] }, { ...plenty, ...deps })
}

test('a round keeps the copies before and after and writes what changed', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('edit.txt', 'before')
  box.write('gone.txt', 'gone')
  box.write('same.txt', 'same')
  const record = await round(box, () => {
    box.write('edit.txt', 'after!')
    box.write('src/new.ts', 'new')
    rmSync(path.join(box.root, 'gone.txt'))
  })

  assert.ok(record)
  assert.deepEqual(
    record.files.map(({ rel, change, skip }) => [rel, change, skip]),
    [
      ['edit.txt', 'modified', null],
      ['gone.txt', 'deleted', null],
      ['src/new.ts', 'created', null],
    ],
  )
  for (const file of record.files) {
    if (file.before) assert.ok(await hasBlob(box.vault, file.before))
    if (file.after) assert.ok(await hasBlob(box.vault, file.after))
  }
  assert.deepEqual(Object.keys(record.dirs), ['src'])
  const saved = JSON.parse(
    readFileSync(path.join(box.vault, 'turns', `${record.id}.json`), 'utf8'),
  ) as CheckpointRecord

  assert.equal(saved.turnKey, 'request-1')
  assert.equal(saved.v, 1)
})

test('a round that changed nothing writes nothing', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'a')
  assert.equal(await round(box, () => {}), null)
  assert.deepEqual(readdirSync(box.vault).includes('turns'), false)
})

test('the scan after a round is the base of the next: nothing is copied again', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'a')
  await round(box, () => box.write('b.txt', 'b'))
  const blobs = () => readdirSync(path.join(box.vault, 'blobs'), { recursive: true }).length
  const before = blobs()

  await round(box, () => {})
  assert.equal(blobs(), before)
})

test('a file over 5 MB is listed without a copy', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('big.bin', Buffer.alloc(LIMITS.fileBytes + 1))
  const record = await round(box, () => box.write('big.bin', Buffer.alloc(LIMITS.fileBytes + 2)))

  assert.equal(record?.files[0]?.skip, 'too_big')
})

test('files that usually hold a password or a key are listed without a copy', async (t) => {
  const box = sandbox()

  t.after(box.done)
  for (const name of ['.env.local', 'server.pem', 'app.KEY', 'id_rsa.pub', '.npmrc'])
    box.write(name, 'one')
  const record = await round(box, () => {
    for (const name of ['.env.local', 'server.pem', 'app.KEY', 'id_rsa.pub', '.npmrc'])
      box.write(name, 'second')
  })

  assert.equal(record?.files.length, 5)
  for (const file of record?.files ?? []) {
    assert.equal(file.skip, 'secret')
    assert.equal(file.before, null)
    assert.equal(file.after, null)
  }
})

test('a hardlinked file is never copied', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const secret = box.write('../outside/key', 'secret')

  linkSync(secret, path.join(box.root, 'key'))
  const record = await round(box, () => box.write('key', 'changed'))

  assert.equal(record?.files[0]?.skip, 'hardlink')
  assert.equal(record?.files[0]?.before, null)
})

test('past the folder budget or the free space, a file is not copied', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'aaaa')
  const small = { limits: { ...LIMITS, folderBytes: 2 } }
  const record = await round(box, () => box.write('a.txt', 'bbbbb'), small)

  assert.equal(record?.files[0]?.skip, 'no_room')
  const full = sandbox()

  t.after(full.done)
  full.write('a.txt', 'aaaa')
  const tight = { free: () => Promise.resolve(LIMITS.freeBytes + 3) }
  const second = await round(full, () => full.write('a.txt', 'bbbbb'), tight)

  assert.equal(second?.files[0]?.skip, 'no_room')
})

test('once the prompt is let go, nothing more is copied until the end (review 4)', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'a')
  box.write('b.txt', 'b')
  const released = new AbortController()

  released.abort()
  const budget = { totalUsed: 0 }
  const begun = await begin(box.folder, [box.base], budget, released.signal, plenty)

  assert.equal(begun.incomplete, true)
  assert.equal(
    Object.values(begun.index).some((entry) => entry.hash),
    false,
  )
  assert.equal(readdirSync(box.vault).includes('blobs'), false)
  box.write('a.txt', 'changed')
  const record = await end(box.folder, [box.base], budget, { begun, turn, flags: [] }, plenty)

  assert.deepEqual(
    record?.files.map(({ rel, skip }) => [rel, skip]),
    [['a.txt', 'no_copy']],
  )
  assert.ok(record?.flags.includes('incomplete'))
})

test('overlapped rounds skip every file they changed', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'a')
  const budget = { totalUsed: 0 }
  const begun = await begin(box.folder, [box.base], budget, open(), plenty)

  box.write('a.txt', 'b')
  const record = await end(
    box.folder,
    [box.base],
    budget,
    { begun, turn, flags: ['overlapped'] },
    plenty,
  )

  assert.equal(record?.files[0]?.skip, 'overlapped')
})

/** Swaps `rel` for a link to `target` once the scan is done, right before the first copy. */
function swapOnce(box: ReturnType<typeof sandbox>, rel: string, target: string) {
  let swapped = false

  return {
    free: () => {
      if (!swapped) {
        swapped = true
        const abs = path.join(box.root, rel)

        renameSync(abs, `${abs}-moved`)
        symlinkSync(target, abs, 'dir')
      }

      return Promise.resolve(Number.MAX_SAFE_INTEGER)
    },
  }
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

test('a folder swapped for a link mid-path after the scan: nothing outside is copied', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('sub/a.txt', 'inside')
  const outside = path.dirname(box.write('../outside/a.txt', 'outside'))
  const begun = await begin(box.folder, [box.base], { totalUsed: 0 }, open(), {
    ...swapOnce(box, 'sub', outside),
  })

  assert.equal(begun.index['sub/a.txt']?.hash, undefined)
  assert.equal(begun.index['sub/a.txt']?.skip, 'link_or_special')
  assert.equal(await hasBlob(box.vault, sha('outside')), false)
  assert.equal(await hasBlob(box.vault, sha('inside')), false)
})

test('the same swap during the scan after a round copies nothing outside either', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('sub/deep/a.txt', 'inside')
  const outside = path.dirname(box.write('../outside/deep/a.txt', 'outside'))
  const budget = { totalUsed: 0 }
  const begun = await begin(box.folder, [box.base], budget, open(), plenty)

  box.write('sub/deep/a.txt', 'changed')
  const record = await end(
    box.folder,
    [box.base],
    budget,
    { begun, turn, flags: [] },
    swapOnce(box, 'sub', path.dirname(outside)),
  )

  assert.equal(record?.files[0]?.after, null)
  assert.equal(record?.files[0]?.skip, 'link_or_special')
  assert.equal(await hasBlob(box.vault, sha('outside')), false)
})

test('a root swapped for a link after it was accepted keeps no copy', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'inside')
  const outside = path.dirname(box.write('../outside/a.txt', 'outside'))

  renameSync(box.root, `${box.root}-moved`)
  symlinkSync(outside, box.root, 'dir')
  await assert.rejects(
    begin(box.folder, [box.base], { totalUsed: 0 }, open(), plenty),
    /Folder moved/,
  )
  assert.equal(await hasBlob(box.vault, sha('outside')), false)
})

test('erase never removes anything outside the copies', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await assert.rejects(erase(box.base, box.root), /Outside the copies/)
  await assert.rejects(erase(box.base, box.base), /Outside the copies/)
})
