import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { readRecord, undoTurn } from './restore.ts'
import { blobPath } from './store.ts'
import { realBox, round } from './test-helpers.ts'

import type { sandbox } from './test-helpers.ts'

const sha = (data: string) => createHash('sha256').update(data).digest('hex')

const read = (box: ReturnType<typeof sandbox>, rel: string) =>
  readFileSync(path.join(box.root, rel), 'utf8')

test('a round goes back: edited, deleted and created files, the current content kept', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('edit.txt', 'before')
  box.write('gone.txt', 'gone')
  chmodSync(path.join(box.root, 'edit.txt'), 0o640)
  const record = await round(box, () => {
    box.write('edit.txt', 'after!')
    box.write('src/new.ts', 'new')
    rmSync(path.join(box.root, 'gone.txt'))
  })
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.equal(result.stopped, false)
  assert.deepEqual(result.skipped, [])
  assert.deepEqual(result.restored.map((item) => item.rel).sort(), [
    'edit.txt',
    'gone.txt',
    'src/new.ts',
  ])
  assert.equal(read(box, 'edit.txt'), 'before')
  assert.equal(read(box, 'gone.txt'), 'gone')
  if (process.platform !== 'win32')
    assert.equal(statSync(path.join(box.root, 'edit.txt')).mode & 0o777, 0o640)
  // A created file is handed back for the Trash, never removed here.
  assert.deepEqual(
    result.trash.map((item) => [item.rel, item.current]),
    [['src/new.ts', sha('new')]],
  )
  assert.equal(read(box, 'src/new.ts'), 'new')
  const saved = await readRecord(box.vault, record.id)

  assert.deepEqual(saved.restored.map((item) => [item.rel, item.current]).sort(), [
    ['edit.txt', sha('after!')],
    ['gone.txt', null],
  ])
  assert.ok(existsSync(blobPath(box.vault, sha('after!'))))
  assert.deepEqual(
    readdirSync(box.root).filter((name) => name.startsWith('.mexerica-restore-')),
    [],
  )
  const again = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    again.restored.map((item) => item.rel),
    ['src/new.ts'],
  )
})

test('the hash is checked first: a file changed after the round is not overwritten', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const record = await round(box, () => box.write('a.txt', 'v2'))

  box.write('a.txt', 'mine')
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    result.skipped.map((item) => [item.rel, item.reason]),
    [['a.txt', 'changed_outside']],
  )
  assert.equal(read(box, 'a.txt'), 'mine')
  assert.deepEqual((await readRecord(box.vault, record.id)).restored, [])
})

test('a dry run checks everything and changes nothing', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const record = await round(box, () => box.write('a.txt', 'v2'))
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id, dryRun: true })

  assert.deepEqual(
    result.restored.map((item) => [item.rel, item.beforeSize, item.afterSize]),
    [['a.txt', 2, 2]],
  )
  assert.equal(read(box, 'a.txt'), 'v2')
  assert.deepEqual((await readRecord(box.vault, record.id)).restored, [])
})

test('a file a later round changed waits for that round to go back first', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const first = await round(box, () => box.write('a.txt', 'v2'), 'r1')
  const second = await round(box, () => box.write('a.txt', 'v3'), 'r2')
  const early = await undoTurn({ folder: box.folder, checkpointId: first.id })

  assert.deepEqual(
    early.skipped.map((item) => [item.reason, item.laterAt]),
    [['changed_later_turn', second.endedAt]],
  )
  await undoTurn({ folder: box.folder, checkpointId: second.id })
  assert.equal(read(box, 'a.txt'), 'v2')
  await undoTurn({ folder: box.folder, checkpointId: first.id })
  assert.equal(read(box, 'a.txt'), 'v1')
})

test('a deleted file comes back only where nothing took its place', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('dir/a.txt', 'kept')
  const record = await round(box, () => rmSync(path.join(box.root, 'dir'), { recursive: true }))

  box.write('dir/a.txt', 'other')
  const taken = await undoTurn({ folder: box.folder, checkpointId: record.id, dryRun: true })

  assert.deepEqual(
    taken.skipped.map((item) => item.reason),
    ['path_taken'],
  )
  rmSync(path.join(box.root, 'dir'), { recursive: true })
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    result.restored.map((item) => item.rel),
    ['dir/a.txt'],
  )
  assert.equal(read(box, 'dir/a.txt'), 'kept')
})

test('a copy that expired or was damaged is said so', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'one')
  box.write('b.txt', 'two')
  const record = await round(box, () => {
    box.write('a.txt', 'one!')
    box.write('b.txt', 'two!')
  })

  rmSync(blobPath(box.vault, sha('one')))
  writeFileSync(blobPath(box.vault, sha('two')), 'tampered')
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(result.skipped.map((item) => [item.rel, item.reason]).sort(), [
    ['a.txt', 'expired'],
    ['b.txt', 'copy_damaged'],
  ])
  assert.equal(read(box, 'a.txt'), 'one!')
})

test('a folder moved or swapped stops everything', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const record = await round(box, () => box.write('a.txt', 'v2'))

  renameSync(box.root, `${box.root}-old`)
  mkdirSync(box.root)
  writeFileSync(path.join(box.root, 'a.txt'), 'v2')
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.equal(result.stopped, true)
  assert.deepEqual(
    result.skipped.map((item) => item.reason),
    ['folder_changed'],
  )
  assert.equal(read(box, 'a.txt'), 'v2')
})

test('a parent folder turned into a link is never followed', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('src/a.txt', 'v1')
  const record = await round(box, () => box.write('src/a.txt', 'v2'))
  const outside = path.join(box.dir, 'outside')

  mkdirSync(outside)
  writeFileSync(path.join(outside, 'a.txt'), 'v2')
  rmSync(path.join(box.root, 'src'), { recursive: true })
  symlinkSync(outside, path.join(box.root, 'src'))
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    result.skipped.map((item) => item.reason),
    ['folder_changed'],
  )
  assert.equal(readFileSync(path.join(outside, 'a.txt'), 'utf8'), 'v2')
})

test('a file that became a link is not written through', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const record = await round(box, () => box.write('a.txt', 'v2'))
  const outside = path.join(box.dir, 'secret.txt')

  writeFileSync(outside, 'v2')
  rmSync(path.join(box.root, 'a.txt'))
  symlinkSync(outside, path.join(box.root, 'a.txt'))
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    result.skipped.map((item) => item.reason),
    ['changed_outside'],
  )
  assert.equal(readFileSync(outside, 'utf8'), 'v2')
})

test('an aborted undo leaves the rest as the Bot came back', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'a1')
  box.write('b.txt', 'b1')
  const record = await round(box, () => {
    box.write('a.txt', 'a2')
    box.write('b.txt', 'b2')
  })
  const abort = new AbortController()

  abort.abort()
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id }, abort.signal)

  assert.deepEqual(
    result.skipped.map((item) => item.reason),
    ['bot_resumed', 'bot_resumed'],
  )
  assert.equal(read(box, 'a.txt'), 'a2')
})

test('only the files asked for, and a name the round does not list is ignored', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'a1')
  box.write('b.txt', 'b1')
  const record = await round(box, () => {
    box.write('a.txt', 'a2')
    box.write('b.txt', 'b2')
  })
  const result = await undoTurn({
    folder: box.folder,
    checkpointId: record.id,
    rels: ['b.txt', '../x', 'zzz'],
  })

  assert.deepEqual(
    result.restored.map((item) => item.rel),
    ['b.txt'],
  )
  assert.equal(read(box, 'a.txt'), 'a2')
  assert.equal(read(box, 'b.txt'), 'b1')
})

test('no permission to write is said so', { skip: process.getuid?.() === 0 }, async (t) => {
  const box = await realBox()

  t.after(() => {
    chmodSync(path.join(box.root, 'src'), 0o755)
    box.done()
  })
  box.write('src/a.txt', 'v1')
  const record = await round(box, () => box.write('src/a.txt', 'v2'))

  chmodSync(path.join(box.root, 'src'), 0o555)
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    result.skipped.map((item) => item.reason),
    ['no_permission'],
  )
})

test('a round id that is not one is refused', async (t) => {
  const box = await realBox()

  t.after(box.done)
  await assert.rejects(undoTurn({ folder: box.folder, checkpointId: '../../x' }))
})
