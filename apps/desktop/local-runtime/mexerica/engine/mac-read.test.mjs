// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test as nodeTest } from 'node:test'

const load = createRequire(import.meta.url)
const supported = process.platform === 'darwin' || (process.platform === 'linux' && process.argv[2])
const test = supported ? nodeTest : nodeTest.skip
const native = supported ? load(path.resolve(process.argv[2])) : undefined
const race = supported && process.argv[3] ? load(path.resolve(process.argv[3])) : undefined
const refused = { message: 'WORKSPACE_READ_REFUSED' }

function fixture(t, base = os.tmpdir()) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(base, 'mac-read-')))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

test('reads regular files, including empty and binary files, at the exact bound', (t) => {
  const root = fixture(t)
  const bytes = Buffer.from([0, 255, 1, 128])
  fs.mkdirSync(path.join(root, 'folder'))
  fs.writeFileSync(path.join(root, 'folder', 'data'), bytes)
  fs.writeFileSync(path.join(root, 'empty'), '')
  assert.equal(native.kind(root, '.'), 'directory')
  assert.equal(native.kind(root, 'folder/data'), 'file')
  assert.deepEqual(native.read(root, 'folder/data', 4), bytes)
  assert.deepEqual(native.read(root, 'empty', 0), Buffer.alloc(0))
  assert.throws(() => native.read(root, 'folder/data', 3), refused)
  assert.throws(() => native.read(root, 'folder', 4), refused)
  assert.throws(() => native.list(root, 'empty', 4), refused)
})

test('lists names only, without classifying or descending, and bounds visited', (t) => {
  const root = fixture(t)
  fs.mkdirSync(path.join(root, 'folder'))
  fs.writeFileSync(path.join(root, 'folder', 'nested'), '')
  fs.symlinkSync('not-there', path.join(root, 'link'))
  fs.writeFileSync(path.join(root, 'file'), '')
  assert.deepEqual(native.list(root, '.', 0), { names: [], visited: 1 })
  const partial = native.list(root, '.', 2)
  assert.equal(partial.visited, 3)
  assert.equal(partial.names.length, 2)
  const done = native.list(root, '.', 3)
  assert.equal(done.visited, 3)
  assert.deepEqual(done.names.sort(), ['file', 'folder', 'link'])
})

test('does not return unsafe names, but counts them against the enumeration budget', (t) => {
  const root = fixture(t)
  fs.writeFileSync(path.join(root, 'unsafe\nname'), '')
  assert.deepEqual(native.list(root, '.', 1), { names: [], visited: 1 })
})

test('refuses traversal, noncanonical roots, bad encodings and invalid bounds', (t) => {
  const root = fixture(t)
  for (const name of [
    '',
    '../escape',
    '/file',
    './file',
    'a/../file',
    'a//file',
    'a/',
    '~file',
    'a\\file',
    'a\0b',
    'a\uD800b',
    'a\nb',
    'x'.repeat(256),
    Array(21).fill('a').join('/'),
  ]) {
    assert.equal(native.kind(root, name), 'skip')
    assert.throws(() => native.read(root, name, 4), refused)
    assert.throws(() => native.list(root, name, 4), refused)
  }
  for (const badRoot of ['', '.', '/', `${root}/`, `${root}/.`, `${root}/../whatever`]) {
    assert.throws(() => native.list(badRoot, '.', 4), refused)
  }
  for (const limit of [-1, NaN, Infinity, 1.5, '4', 2 ** 32, {}, null]) {
    assert.throws(() => native.read(root, '.', limit), refused)
    assert.throws(() => native.list(root, '.', limit), refused)
  }
  assert.throws(() => native.read(root, 'a'), refused)
  assert.throws(() => native.list(root, '.', 3, 4), refused)
})

test('refuses symlinks on either side of the boundary, hard links and special files', (t) => {
  const root = fixture(t)
  const other = fixture(t)
  fs.writeFileSync(path.join(other, 'outside'), 'fixture')
  fs.symlinkSync(other, path.join(root, 'directory-link'))
  fs.symlinkSync(path.join(other, 'outside'), path.join(root, 'file-link'))
  fs.linkSync(path.join(other, 'outside'), path.join(root, 'hard-link'))
  fs.symlinkSync('file-link', path.join(root, 'relative-link'))
  assert.equal(spawnSync('mkfifo', [path.join(root, 'pipe')]).status, 0)
  for (const name of [
    'directory-link/outside',
    'file-link',
    'hard-link',
    'relative-link',
    'pipe',
  ]) {
    assert.equal(native.kind(root, name), 'skip')
    assert.throws(() => native.read(root, name, 16), refused)
  }
  assert.throws(() => native.list(path.join(root, 'directory-link'), '.', 16), refused)
})

test('rejects a replacement between fstatat and openat', { skip: !race }, (t) => {
  const root = fixture(t)
  fs.writeFileSync(path.join(root, 'race-open'), 'original')
  fs.writeFileSync(path.join(root, 'replacement'), 'new-file')
  assert.throws(() => race.read(root, 'race-open', 16), refused)
  assert.equal(fs.readFileSync(path.join(root, 'race-open'), 'utf8'), 'new-file')
})

test('discards data when the file changes mid-read', { skip: !race }, (t) => {
  const root = fixture(t)
  const file = path.join(root, 'race-read')
  fs.writeFileSync(file, 'original')
  fs.utimesSync(file, 1, 1)
  assert.throws(() => race.read(root, 'race-read', 16), refused)
  assert.equal(fs.readFileSync(file, 'utf8'), 'Xriginal')
})

test('discards names when the listed directory moves mid-list', { skip: !race }, (t) => {
  const root = fixture(t)
  fs.mkdirSync(path.join(root, 'listed'))
  fs.writeFileSync(path.join(root, 'listed', 'race-list'), '')
  assert.throws(() => race.list(root, 'listed', 16), refused)
  assert.equal(fs.existsSync(path.join(root, 'renamed', 'race-list')), true)
})

test(
  'rejects a volume change and a same-device bind mount',
  {
    skip: process.platform !== 'linux' || process.argv[4] !== '--mount-test',
  },
  (t) => {
    const root = fixture(t)
    const other = fixture(t)
    const target = path.join(root, 'mounted')
    fs.mkdirSync(target)
    for (const options of [
      ['--bind', other],
      ['-t', 'tmpfs', 'tmpfs'],
    ]) {
      assert.equal(spawnSync('mount', [...options, target]).status, 0)
      try {
        fs.writeFileSync(path.join(target, 'data'), 'fixture')
        assert.equal(native.kind(root, 'mounted'), 'skip')
        assert.throws(() => native.list(root, 'mounted', 16), refused)
        assert.throws(() => native.read(root, 'mounted/data', 16), refused)
        assert.throws(() => native.list(target, '.', 16), refused)
      } finally {
        assert.equal(spawnSync('umount', [target]).status, 0)
      }
    }
  },
)

test(
  'normalizes NFC on macOS without accepting a differently cased path',
  {
    skip: process.platform !== 'darwin',
  },
  (t) => {
    const root = fixture(t)
    const decomposed = 'a\u0301'
    fs.writeFileSync(path.join(root, decomposed), 'fixture')
    assert.deepEqual(native.list(root, '.', 10), { names: ['á'], visited: 1 })
    assert.equal(native.kind(root, 'Á'), 'skip')
    assert.equal(native.read(root, 'á', 10).toString(), 'fixture')
    assert.equal(native.read(root, decomposed, 10).toString(), 'fixture')
  },
)

test(
  'accepts the APFS data-volume spelling under /Users and /private',
  {
    skip: process.platform !== 'darwin',
  },
  (t) => {
    const tmp = fixture(t, '/private/tmp').replace(/^\/System\/Volumes\/Data(?=\/)/u, '')
    for (const canonical of ['/Users', tmp]) {
      const explicit = `/System/Volumes/Data${canonical}`
      assert.equal(native.kind(canonical, '.'), 'directory')
      assert.equal(native.kind(explicit, '.'), 'directory')
    }
  },
)
