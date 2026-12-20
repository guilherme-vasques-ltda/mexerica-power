// What happens between the check and the write (MEP-1305): `rename` and `open` are wrapped to
// change the folder, abort or fill the disk at that exact moment.
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import { mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { mock, test } from 'node:test'

let onRename: ((from: string) => void) | undefined
let onOpen: ((file: string) => void) | undefined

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
      onOpen?.(file)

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
