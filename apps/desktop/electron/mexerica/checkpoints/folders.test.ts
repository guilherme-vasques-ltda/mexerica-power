import assert from 'node:assert/strict'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { readFolders, rememberFolder } from './folders.ts'
import { sandbox } from './test-helpers.ts'

test('folders are remembered most recent first, once each, in a private file', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const file = path.join(box.dir, 'data', 'folders.json')
  const other = path.join(box.dir, 'other')

  mkdirSync(other)
  await rememberFolder(file, box.root, 1)
  await rememberFolder(file, other, 2)
  await rememberFolder(file, box.root, 3)
  await rememberFolder(file, 'relative', 4)
  assert.deepEqual(
    (await readFolders(file)).map((item) => [path.basename(item.path), item.at]),
    [
      ['project', 3],
      ['other', 2],
    ],
  )
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
})

test('a damaged file reads as no folders', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const file = path.join(box.dir, 'folders.json')

  writeFileSync(file, '{"folders":[{"path":1}]')
  assert.deepEqual(await readFolders(file), [])
  writeFileSync(file, '{"folders":[{"path":1},{"path":"/x","identity":"i","at":1}]}')
  assert.deepEqual(await readFolders(file), [{ path: '/x', identity: 'i', at: 1 }])
})
