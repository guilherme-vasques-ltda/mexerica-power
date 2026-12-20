// What happens between the check and the write (MEP-1305): `rename` and `open` are wrapped to
// change the folder, abort or fill the disk at that exact moment.
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import {
  constants,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { mock, test } from 'node:test'

let onRename: ((from: string) => void) | undefined
let onOpen: ((file: string, flags: unknown) => void) | undefined

mock.module('node:fs/promises', {
  namedExports: {
    ...fs,
    rename: async (from: string, to: string) => {
      onRename?.(from)

      return fs.rename(from, to)
    },
    open: async (
      file: string,
      ...rest: Parameters<typeof fs.open> extends [unknown, ...infer R] ? R : never
    ) => {
      onOpen?.(file, rest[0])

      return fs.open(file, ...rest)
    },
  },
})

const { undoTurn } = await import('./restore.ts')
const { realBox, round } = await import('./test-helpers.ts')

const restoring = (file: string) => path.basename(file).startsWith('.mexerica-restore-')

test('a parent swapped for a link between the check and the rename stops the batch', async (t) => {
  const box = await realBox()

  t.after(() => {
    onRename = undefined
    box.done()
  })
  box.write('src/a.txt', 'a1')
  box.write('src/b.txt', 'b1')
  const record = await round(box, () => {
    box.write('src/a.txt', 'a2')
    box.write('src/b.txt', 'b2')
  })
  const outside = path.join(box.dir, 'outside')

  onRename = (from) => {
    if (!restoring(from) || onRename === undefined) return
    onRename = undefined
    const src = path.join(box.root, 'src')

    renameSync(src, path.join(box.dir, 'moved'))
    mkdirSync(outside)
    renameSync(
      path.join(box.dir, 'moved', path.basename(from)),
      path.join(outside, path.basename(from)),
    )
    symlinkSync(outside, src)
  }
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.equal(result.stopped, true)
  assert.deepEqual(result.restored, [])
  assert.deepEqual(
    result.skipped.map((item) => item.reason),
    ['folder_changed', 'folder_changed'],
  )
  assert.equal(readFileSync(path.join(box.dir, 'moved', 'a.txt'), 'utf8'), 'a2')
  assert.deepEqual(readdirSync(outside), [])
})

test('a parent swapped for a link while a deleted file is written again leaves nothing outside', async (t) => {
  const box = await realBox()

  t.after(() => {
    onOpen = undefined
    box.done()
  })
  box.write('src/a.txt', 'a1')
  const record = await round(box, () => rmSync(path.join(box.root, 'src', 'a.txt')))
  const outside = path.join(box.dir, 'outside')
  const target = path.join(box.root, 'src', 'a.txt')

  const READ_ONLY = constants.O_RDONLY + (constants.O_NOFOLLOW ?? 0)

  onOpen = (file, flags) => {
    if (file !== target || typeof flags !== 'number' || flags === READ_ONLY) return
    onOpen = undefined
    mkdirSync(outside)
    renameSync(path.join(box.root, 'src'), path.join(box.dir, 'moved'))
    symlinkSync(outside, path.join(box.root, 'src'))
  }
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.equal(result.stopped, true)
  assert.deepEqual(result.restored, [])
  assert.deepEqual(readdirSync(outside), [])
})

test('content changed with the same size and time right before the write is not overwritten', async (t) => {
  const box = await realBox()

  t.after(() => {
    onOpen = undefined
    box.done()
  })
  box.write('a.txt', 'a1')
  const record = await round(box, () => box.write('a.txt', 'a2'))
  const file = path.join(box.root, 'a.txt')

  onOpen = (opened) => {
    if (!restoring(opened)) return
    onOpen = undefined
    const { atime, mtime } = statSync(file)

    writeFileSync(file, 'a9')
    utimesSync(file, atime, mtime)
  }
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    result.skipped.map((item) => [item.rel, item.reason]),
    [['a.txt', 'changed_outside']],
  )
  assert.equal(readFileSync(file, 'utf8'), 'a9')
  assert.deepEqual(readdirSync(box.root).filter(restoring), [])
})

test('a prompt during the undo stops it after the file it is on', async (t) => {
  const box = await realBox()

  t.after(() => {
    onRename = undefined
    box.done()
  })
  box.write('a.txt', 'a1')
  box.write('b.txt', 'b1')
  const record = await round(box, () => {
    box.write('a.txt', 'a2')
    box.write('b.txt', 'b2')
  })
  const abort = new AbortController()

  onRename = (from) => {
    if (restoring(from)) abort.abort()
  }
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id }, abort.signal)

  assert.deepEqual(
    result.restored.map((item) => item.rel),
    ['b.txt'],
  )
  assert.deepEqual(
    result.skipped.map((item) => [item.rel, item.reason]),
    [['a.txt', 'bot_resumed']],
  )
  assert.equal(readFileSync(path.join(box.root, 'b.txt'), 'utf8'), 'b1')
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'a2')
  assert.deepEqual(readdirSync(box.root).filter(restoring), [])
})

test('a full disk leaves the file as it was and no temporary file behind', async (t) => {
  const box = await realBox()

  t.after(() => {
    onOpen = undefined
    box.done()
  })
  box.write('a.txt', 'a1')
  const record = await round(box, () => box.write('a.txt', 'a2'))

  onOpen = (file) => {
    if (!restoring(file)) return
    throw Object.assign(new Error('full'), { code: 'ENOSPC' })
  }
  const result = await undoTurn({ folder: box.folder, checkpointId: record.id })

  assert.deepEqual(
    result.skipped.map((item) => item.reason),
    ['disk_full'],
  )
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'a2')
  assert.deepEqual(readdirSync(box.root).filter(restoring), [])
})
