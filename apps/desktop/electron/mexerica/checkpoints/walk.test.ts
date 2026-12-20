import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { sandbox } from './test-helpers.ts'
import { walk } from './walk.ts'

test('a scan lists files and folders, never follows a link and skips rebuilt folders', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'a')
  box.write('src/b.ts', 'b')
  box.write('node_modules/x/index.js', 'x')
  box.write('.git/HEAD', 'ref')
  box.write('.mexerica-restore-123', 'tmp')
  box.write('ação.md', 'nfc')
  const outside = box.write('../outside/secret.txt', 'secret')

  symlinkSync(path.dirname(outside), path.join(box.root, 'link'))
  const scan = await walk(box.root)

  assert.deepEqual(Object.keys(scan.entries).sort(), [
    'a.txt',
    'ação.md',
    'link',
    'src',
    'src/b.ts',
  ])
  assert.equal(scan.entries.link?.kind, 'link')
  assert.equal(scan.entries.src?.kind, 'dir')
  assert.equal(scan.entries['a.txt']?.size, 1)
  assert.equal(scan.partial, false)
})

test('a scan stops at the entry and depth limits and says it is partial', async (t) => {
  const box = sandbox()

  t.after(box.done)
  for (let i = 0; i < 5; i += 1) box.write(`f${String(i)}.txt`, 'x')
  assert.equal((await walk(box.root, [], { entries: 3, depth: 40 })).partial, true)
  assert.equal(Object.keys((await walk(box.root, [], { entries: 3, depth: 40 })).entries).length, 3)
  mkdirSync(path.join(box.root, 'a', 'b', 'c'), { recursive: true })
  const deep = await walk(box.root, [], { entries: 100, depth: 2 })

  assert.equal(deep.partial, true)
  assert.equal(deep.entries['a/b/c'], undefined)
})

test('a scan never enters the copies, even inside the folder', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('kept.txt', 'k')
  box.write('vault/blobs/aa/x', 'copy')
  const scan = await walk(box.root, [path.join(box.root, 'vault')])

  assert.deepEqual(Object.keys(scan.entries), ['kept.txt'])
})

test('a name with a control character is left out', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('bad\u0007name', 'x')
  assert.deepEqual(Object.keys((await walk(box.root)).entries), [])
})
