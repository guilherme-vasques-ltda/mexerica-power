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
