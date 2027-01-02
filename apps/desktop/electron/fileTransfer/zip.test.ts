// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { zipEntriesToFile } from './zip.ts'

test('folder uploads stop at the compressed size limit and honor cancellation', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zip-test-'))

  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'input')

  await writeFile(path, Buffer.alloc(65536))
  const entries = [{ path, fileName: 'input', relPath: 'input', size: 65536, contentType: null }]
  const dest = join(dir, 'archive.zip')

  await assert.rejects(zipEntriesToFile(entries, dest, undefined, 40), /too large/i)
  assert.ok((await stat(dest)).size <= 40)
  await zipEntriesToFile(entries, dest, undefined, 1024)
  assert.ok((await stat(dest)).size > 40)
  await assert.rejects(zipEntriesToFile(entries, dest, AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(zipEntriesToFile(entries, dir), { code: 'EISDIR' })
})

test('a file deleted after it was listed is left out, and the others still go', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zip-test-'))

  t.after(() => rm(dir, { recursive: true, force: true }))
  const entry = (name: string) => ({
    path: join(dir, name),
    fileName: name,
    relPath: name,
    size: 1,
    contentType: null,
  })
  const dest = join(dir, 'archive.zip')

  await writeFile(join(dir, 'kept.txt'), 'a')
  await writeFile(join(dir, 'empty.txt'), '')
  const entries = [entry('gone.txt'), entry('kept.txt'), entry('empty.txt')]

  assert.equal(await zipEntriesToFile(entries, dest), 2)
  const zip = await readFile(dest)

  assert.ok(zip.includes('kept.txt') && zip.includes('empty.txt'))
  assert.ok(!zip.includes('gone.txt'))
  await assert.rejects(zipEntriesToFile([entry('gone.txt')], dest), /No files to upload/)
  // Anything but a missing file still fails the upload, with its own reason.
  await mkdir(join(dir, 'folder'))
  await assert.rejects(zipEntriesToFile([entry('kept.txt'), entry('folder')], dest), {
    code: 'EISDIR',
  })
})

test('a cancelled upload stops in the middle of a file', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zip-test-'))

  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'large')
  const stop = new AbortController()

  await writeFile(path, Buffer.alloc(32 * 1024 * 1024))
  const entries = Array.from({ length: 4 }, (_, index) => ({
    path,
    fileName: 'large',
    relPath: `large-${String(index)}`,
    size: 32 * 1024 * 1024,
    contentType: null,
  }))
  const packing = zipEntriesToFile(entries, join(dir, 'archive.zip'), stop.signal)

  setTimeout(() => stop.abort(), 20)
  await assert.rejects(packing, { name: 'AbortError' })
})
