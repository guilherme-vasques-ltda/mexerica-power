import assert from 'node:assert/strict'
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { test } from 'node:test'
import { Worker, isMainThread, workerData } from 'node:worker_threads'

const refused = { message: 'WORKSPACE_READ_REFUSED' }

function whileShared(signal, action, retry) {
  do {
    try {
      action()
      return true
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
    }
    if (!retry) return false
    Atomics.wait(signal, 0, 0, 1)
  } while (true)
}

if (!isMainThread) {
  const { root, outside, state } = workerData
  const signal = new Int32Array(state)
  const target = join(root, 'target')
  const parked = join(root, 'parked')
  while (Atomics.load(signal, 0) === 0) {
    if (!whileShared(signal, () => renameSync(target, parked), false)) continue
    symlinkSync(outside, target, 'junction')
    Atomics.add(signal, 1, 1)
    Atomics.notify(signal, 1)
    Atomics.wait(signal, 0, 0, 2)
    whileShared(signal, () => rmSync(target), true)
    renameSync(parked, target)
  }
} else if (process.platform !== 'win32') {
  test('win-read requires Windows and local NTFS', { skip: true }, () => {})
} else {
  const addon = process.env.MEXERICA_WIN_READ_ADDON
  assert.ok(addon && isAbsolute(addon), 'Set MEXERICA_WIN_READ_ADDON to the absolute .node path')
  const { read, list, kind } = createRequire(import.meta.url)(addon)

  function fixture(t) {
    const base = mkdtempSync(join(realpathSync.native(tmpdir()), 'win-read-'))
    t.after(() => rmSync(base, { recursive: true, force: true }))
    const root = join(base, 'Root')
    const outside = join(base, 'Outside')
    mkdirSync(root)
    mkdirSync(outside)
    writeFileSync(join(outside, 'marker.txt'), 'outside')
    return { base, root, outside }
  }

  test('reads raw bytes and enumerates only immediate names, with exact bounds', (t) => {
    const { root } = fixture(t)
    mkdirSync(join(root, 'Sub'))
    mkdirSync(join(root, 'Empty'))
    writeFileSync(join(root, 'Sub', 'ação-🪟.txt'), Buffer.from([0, 255, 7]))
    writeFileSync(join(root, 'zero'), '')
    assert.equal(kind(root, '.'), 'directory')
    assert.equal(kind(root, 'Sub'), 'directory')
    assert.equal(kind(root, 'Sub/ação-🪟.txt'), 'file')
    assert.deepEqual(
      read(root.replaceAll('\\', '/'), 'Sub/ação-🪟.txt', 3),
      Buffer.from([0, 255, 7]),
    )
    assert.deepEqual(read(root, 'zero', 0), Buffer.alloc(0))
    assert.throws(() => read(root, 'Sub/ação-🪟.txt', 2), refused)
    assert.throws(() => read(root, 'Sub', 10), refused)
    assert.throws(() => list(root, 'zero', 10), refused)
    assert.deepEqual(list(root, 'Empty', 10), { names: [], visited: 0 })
    assert.deepEqual(list(root, '.', 0), { names: [], visited: 1 })
    const bounded = list(root, '.', 2)
    assert.equal(bounded.names.length, 2)
    assert.equal(bounded.visited, 3)
    assert.ok(bounded.names.every((name) => ['Sub', 'Empty', 'zero'].includes(name)))
    const all = list(root, '.', 30)
    assert.deepEqual(all.names.sort(), ['Empty', 'Sub', 'zero'])
    assert.equal(all.visited, 3)
  })

  test('fails closed on aliases, special names, encodings and untrusted argument shapes', (t) => {
    const { root } = fixture(t)
    writeFileSync(join(root, 'Long Workspace Name.txt'), 'safe')
    writeFileSync(join(root, 'Long Workspace Name.txt:alternate'), 'alternate stream')
    const paths = [
      '',
      '..',
      '../Outside/marker.txt',
      './Long Workspace Name.txt',
      'a//b',
      'a/',
      'a\\b',
      'a/../b',
      '/Long Workspace Name.txt',
      'Long Workspace Name.txt.',
      'Long Workspace Name.txt ',
      'long workspace name.txt',
      'Long Workspace Name.txt::$DATA',
      'Long Workspace Name.txt:alternate',
      'LONGWO~1.TXT',
      'C:Long Workspace Name.txt',
      'C:/Long Workspace Name.txt',
      '\\\\server\\share\\file',
      '\\\\?\\C:\\file',
      '\\\\.\\PIPE\\file',
      'NUL.txt',
      'CONIN$',
      'COM¹.txt',
      'abc\u0000.txt',
      'bad\ud800',
      'bad\udc00',
      'a'.repeat(256),
      Array(21).fill('a').join('/'),
      Array(8).fill('a'.repeat(150)).join('/'),
      'missing.txt',
      {},
    ]
    for (const path of paths) {
      assert.equal(kind(root, path), 'skip', String(path))
      assert.throws(() => read(root, path, 50), refused)
      assert.throws(() => list(root, path, 10), refused)
    }
    for (const invalidRoot of [
      '.',
      root.slice(0, 2),
      `\\\\?\\${root}`,
      '\\\\server\\share',
      join(root, 'Long Workspace Name.txt'),
    ]) {
      assert.equal(kind(invalidRoot, '.'), 'skip')
      assert.throws(() => list(invalidRoot, '.', 10), refused)
    }
    for (const bound of [undefined, '2', -1, 0.1, NaN, Infinity, 2 ** 32]) {
      assert.throws(() => read(root, 'Long Workspace Name.txt', bound), refused)
      assert.throws(() => list(root, '.', bound), refused)
    }
    assert.equal(kind(root, '.', 'extra'), 'skip')
  })

  test('rejects hardlinks and junctions including junctions in the authorized root path', (t) => {
    const { base, root, outside } = fixture(t)
    symlinkSync(outside, join(root, 'link'), 'junction')
    symlinkSync(root, join(base, 'root-link'), 'junction')
    linkSync(join(outside, 'marker.txt'), join(root, 'hardlink.txt'))
    assert.equal(kind(root, 'link'), 'skip')
    assert.equal(kind(root, 'link/marker.txt'), 'skip')
    assert.equal(kind(root, 'hardlink.txt'), 'skip')
    assert.equal(kind(join(base, 'root-link'), '.'), 'skip')
    assert.throws(() => list(root, 'link', 10), refused)
    assert.throws(() => read(root, 'link/marker.txt', 10), refused)
    assert.throws(() => read(root, 'hardlink.txt', 10), refused)
    assert.ok(!list(root, '.', 10).names.includes('link'))
    rmSync(join(root, 'link'))
    rmSync(join(base, 'root-link'))
  })

  test('concurrent replacement of a directory never returns data from the junction target', async (t) => {
    const { root, outside } = fixture(t)
    mkdirSync(join(root, 'target'))
    writeFileSync(join(root, 'target', 'marker.txt'), 'inside')
    writeFileSync(join(outside, 'outside-only'), '')
    assert.equal(read(root, 'target/marker.txt', 10).toString(), 'inside')
    const state = new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT)
    const signal = new Int32Array(state)
    const worker = new Worker(new URL(import.meta.url), { workerData: { root, outside, state } })
    const exit = new Promise((resolve, reject) => {
      worker.once('error', reject)
      worker.once('exit', resolve)
    })
    try {
      if (Atomics.load(signal, 1) === 0) Atomics.wait(signal, 1, 0, 5000)
      assert.ok(Atomics.load(signal, 1) > 0, 'fixture must actually replace a directory')
      for (let i = 0; i < 150; ++i) {
        let bytes, result
        try {
          bytes = read(root, 'target/marker.txt', 10)
        } catch (error) {
          assert.equal(error.message, refused.message)
        }
        try {
          result = list(root, 'target', 10)
        } catch (error) {
          assert.equal(error.message, refused.message)
        }
        if (bytes) assert.equal(bytes.toString(), 'inside')
        if (result) assert.deepEqual(result, { names: ['marker.txt'], visited: 1 })
      }
    } finally {
      Atomics.store(signal, 0, 1)
      Atomics.notify(signal, 0)
      assert.equal(await exit, 0)
    }
    assert.equal(read(root, 'target/marker.txt', 10).toString(), 'inside')
  })
}
