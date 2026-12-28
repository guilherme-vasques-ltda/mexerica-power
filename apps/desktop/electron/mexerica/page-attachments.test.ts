import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { finishPage, stagePage } from './page-attachments.ts'

import type { WebContents } from 'electron'

const sender = () =>
  Object.assign(new EventEmitter(), { isDestroyed: () => false }) as unknown as WebContents

test('simultaneous page drafts keep separate files and discard only their own unfinished batch', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'page-attachments-'))

  t.after(() => rm(root, { recursive: true, force: true }))
  const owner = sender()
  const stage = (version: number) =>
    stagePage(owner, root, 'sales', Uint8Array.of(version), Uint8Array.of(3).buffer)
  const [first, second] = await Promise.all([stage(1), stage(2)])

  await finishPage(sender(), first.id, false)
  assert.deepEqual([...(await readFile(first.files[0]!))], [1])
  await finishPage(owner, first.id, false)
  await finishPage(owner, second.id, true)
  await finishPage(owner, second.id, false)
  assert.deepEqual(await readdir(join(root, 'pasted-attachments')), [second.id])
  assert.deepEqual([...(await readFile(second.files[0]!))], [2])
  assert.deepEqual([...(await readFile(second.files[1]!))], [3])
  await assert.rejects(
    stagePage(owner, root, 'sales', Uint8Array.of(4), -1 as unknown as ArrayBuffer),
  )
  assert.deepEqual(await readdir(join(root, 'pasted-attachments')), [second.id])
})

test('one page plus the remaining two review images in order, bounded and removable', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'page-review-'))

  t.after(() => rm(root, { recursive: true, force: true }))
  const owner = sender()
  const stage = (images: ArrayBuffer[]) =>
    stagePage(owner, root, 'sample', Uint8Array.of(8), images)
  const { files, id } = await stage([Uint8Array.of(1).buffer, Uint8Array.of(3).buffer])

  assert.deepEqual(
    await Promise.all(files.map(async (file) => (await readFile(file))[0])),
    [8, 1, 3],
  )
  await finishPage(owner, id, false)
  for (const batch of [
    [],
    [new ArrayBuffer(0)],
    Array.from({ length: 6 }, () => new ArrayBuffer(1)),
    [new ArrayBuffer(5 * 1024 * 1024), new ArrayBuffer(1)],
  ])
    await assert.rejects(stage(batch), /Invalid page images/)
  assert.deepEqual(await readdir(join(root, 'pasted-attachments')), [])
})
