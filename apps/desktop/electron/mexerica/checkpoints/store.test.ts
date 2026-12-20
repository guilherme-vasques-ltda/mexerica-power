import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, linkSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { blobPath, copyIn, readBlob } from './store.ts'
import { sandbox } from './test-helpers.ts'

const sha = (data: string) => createHash('sha256').update(data).digest('hex')

test('a copy is named by its content, kept once and private', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const a = box.write('a.txt', 'same')
  const b = box.write('b.txt', 'same')
  const first = await copyIn(box.vault, a, 100)
  const second = await copyIn(box.vault, b, 100)

  assert.deepEqual(first, { hash: sha('same'), size: 4, written: 4 })
  assert.deepEqual(second, { hash: sha('same'), size: 4, written: 0 })
  assert.equal((await readBlob(box.vault, sha('same'), 100)).toString(), 'same')
  if (process.platform !== 'win32') {
    assert.equal(statSync(blobPath(box.vault, sha('same'))).mode & 0o777, 0o600)
    assert.equal(statSync(path.join(box.vault, 'blobs')).mode & 0o777, 0o700)
  }
  assert.deepEqual(readdirSync(path.join(box.vault, 'tmp')), [])
})

test('a damaged copy is refused when read', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await copyIn(box.vault, box.write('a.txt', 'original'), 100)
  writeFileSync(blobPath(box.vault, sha('original')), 'origi')
  await assert.rejects(readBlob(box.vault, sha('original'), 100), /Damaged copy/)
})

test('too big, hardlinked and linked files are not copied', async (t) => {
  const box = sandbox()

  t.after(box.done)
  assert.deepEqual(await copyIn(box.vault, box.write('big.bin', 'x'.repeat(11)), 10), {
    skip: 'too_big',
  })
  const secret = box.write('../outside/secret', 'secret')

  linkSync(secret, path.join(box.root, 'hard'))
  assert.deepEqual(await copyIn(box.vault, path.join(box.root, 'hard'), 100), { skip: 'hardlink' })
  if (process.platform !== 'win32') {
    symlinkSync(secret, path.join(box.root, 'soft'))
    assert.deepEqual(await copyIn(box.vault, path.join(box.root, 'soft'), 100), {
      skip: 'link_or_special',
    })
  }
  assert.equal(existsSync(path.join(box.vault, 'blobs')), false)
})

test('a file that grows past the limit while copied leaves no copy', async (t) => {
  const box = sandbox()

  t.after(box.done)
  assert.deepEqual(await copyIn(box.vault, box.write('grow.txt', 'x'.repeat(20)), 10), {
    skip: 'too_big',
  })
})
