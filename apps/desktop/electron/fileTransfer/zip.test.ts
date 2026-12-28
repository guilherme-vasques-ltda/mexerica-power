// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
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
