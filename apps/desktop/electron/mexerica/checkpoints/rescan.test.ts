// The scan that trusts an earlier copy (MEP-1305): when it may, when it must read the file again,
// and how little it asks of the disk when nothing changed.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs, {
  appendFileSync,
  chmodSync,
  copyFileSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import fsp from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import path from 'node:path'
import { mock, test } from 'node:test'

import { begin, end } from './engine.ts'
import { undoTurn } from './restore.ts'
import { blobPath, copyIn } from './store.ts'
import { realBox, sandbox } from './test-helpers.ts'
import { walk } from './walk.ts'

import type { Budget } from './engine.ts'
import type { FolderIndex, IndexEntry } from './types.ts'
import type { TestContext } from 'node:test'

const turn = { teamId: 'team-1', sessionId: 'conversation-1', turnKey: 'request-1' }
const plenty = { free: () => Promise.resolve(Number.MAX_SAFE_INTEGER) }
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const start = (box: ReturnType<typeof sandbox>, budget: Budget = { totalUsed: 0 }, deps = {}) =>
  begin(box.folder, [box.base], budget, new AbortController().signal, { ...plenty, ...deps })

async function round(box: ReturnType<typeof sandbox>, work: () => void, budget?: Budget) {
  const used = budget ?? { totalUsed: 0 }
  const begun = await start(box, used)

  work()

  return end(box.folder, [box.base], used, { begun, turn, flags: [] }, plenty)
}

const indexFile = (box: ReturnType<typeof sandbox>) => path.join(box.vault, 'index.json')
const readIndex = (box: ReturnType<typeof sandbox>) =>
  JSON.parse(readFileSync(indexFile(box), 'utf8')) as FolderIndex

/** A change the file's times do not tell: the last scan is made to have seen today's stat. */
function hideChange(box: ReturnType<typeof sandbox>, rel: string, seen: Partial<IndexEntry> = {}) {
  const index = readIndex(box)
  const stat = statSync(path.join(box.root, rel))

  index[rel] = {
    ...index[rel],
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
    dev: stat.dev,
    ino: stat.ino,
    nlink: stat.nlink,
    ...seen,
  }
  writeFileSync(indexFile(box), JSON.stringify(index))
}

/** The clock `ms` from now: the files written so far have settled, or are ahead of it. */
function later(t: TestContext, ms: number) {
  t.mock.timers.reset()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + ms })
}

/** Counts, and may slow down, calls of `node:fs` while `work` runs. */
async function counting(work: () => Promise<unknown>, slowMs = 0) {
  const real = fs.lstatSync
  const inPlace = mock.method(fs, 'lstatSync', ((...args: Parameters<typeof real>) => {
    const from = performance.now()

    while (performance.now() - from < slowMs);

    return real(...args)
  }) as typeof real)
  const pooled = [mock.method(fsp, 'lstat'), mock.method(fsp, 'stat')]

  syncBuiltinESMExports()
  try {
    await work()

    return {
      inPlace: inPlace.mock.callCount(),
      pooled: pooled.reduce((sum, method) => sum + method.mock.callCount(), 0),
    }
  } finally {
    mock.restoreAll()
    syncBuiltinESMExports()
  }
}

test('a scan of an unchanged folder makes no trip to the thread pool per file or per copy', async (t) => {
  const box = sandbox()

  t.after(box.done)
  for (let i = 0; i < 300; i += 1) box.write(`d${String(i % 10)}/f${String(i)}.txt`, String(i))
  later(t, 10_000)
  await round(box, () => {})
  const calls = await counting(() => start(box))

  // The folders only: one may be a disk that hangs, so it is never asked for in place.
  assert.equal(calls.inPlace, 300)
  assert.ok(calls.pooled <= 20, `${String(calls.pooled)} trips`)
})

test('one changed file does not make the scan measure every copy again', async (t) => {
  const box = sandbox()
  const budget = { totalUsed: 0, folders: new Map<string, number>() }

  t.after(box.done)
  for (let i = 0; i < 300; i += 1) box.write(`f${String(i)}.txt`, String(i))
  later(t, 10_000)
  await round(box, () => {}, budget)
  box.write('f7.txt', 'changed')
  const calls = await counting(() => start(box, budget))

  assert.ok(calls.pooled <= 20, `${String(calls.pooled)} trips`)
})

test('on a slow disk the files are asked for through the pool, and the scan is the same', async (t) => {
  const box = sandbox()

  t.after(box.done)
  for (let i = 0; i < 60; i += 1) box.write(`d${String(i % 6)}/f${String(i)}.txt`, String(i))
  const fast = await walk(box.root)
  let slow: Awaited<ReturnType<typeof walk>> | undefined
  const calls = await counting(async () => {
    slow = await walk(box.root)
  }, 1)

  assert.deepEqual(slow, fast)
  assert.deepEqual(Object.keys(slow!.entries), Object.keys(fast.entries))
  assert.ok(calls.inPlace <= 8, `${String(calls.inPlace)} calls in place`)
})

test('a rewrite in the clock tick of the last read is seen, however late the next scan', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'one')
  await round(box, () => box.write('a.txt', 'two'))
  box.write('a.txt', 'six')
  hideChange(box, 'a.txt')
  later(t, 60_000)
  assert.equal((await start(box)).index['a.txt']?.hash, sha('six'))
})

test('an index from before the mark is read once more, then trusted', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'one')
  later(t, 10_000)
  await round(box, () => {})
  const old = readIndex(box)

  delete old['a.txt'].settled
  old['a.txt'].hash = sha('stale')
  mkdirSync(path.dirname(blobPath(box.vault, sha('stale'))), { recursive: true })
  writeFileSync(blobPath(box.vault, sha('stale')), 'stale')
  writeFileSync(indexFile(box), JSON.stringify(old))
  assert.equal((await start(box)).index['a.txt']?.hash, sha('one'))
  await round(box, () => {})
  assert.equal(readIndex(box)['a.txt'].settled, true)
})

test('a clock moved back: a file dated ahead is read at every scan', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'one')
  later(t, 10_000)
  await round(box, () => {})
  box.write('a.txt', 'six')
  hideChange(box, 'a.txt')
  later(t, -70_000)
  const { index } = await start(box)

  assert.equal(index['a.txt']?.hash, sha('six'))
  assert.equal(index['a.txt']?.settled, undefined)
})

test('same size and same modified time is still a change', async (t) => {
  const box = sandbox()
  const old = new Date(Date.now() - 86_400_000)
  const names = ['touched.txt', 'renamed.txt', 'copied.txt']

  t.after(box.done)
  for (const name of names) utimesSync(box.write(name, 'one'), old, old)
  later(t, 10_000)
  await round(box, () => {})
  utimesSync(box.write('touched.txt', 'six'), old, old)
  const swap = box.write('../swap', 'six')

  utimesSync(swap, old, old)
  renameSync(swap, path.join(box.root, 'renamed.txt'))
  copyFileSync(path.join(box.root, 'touched.txt'), path.join(box.root, 'copied.txt'))
  utimesSync(path.join(box.root, 'copied.txt'), old, old)
  const { index } = await start(box)

  for (const name of names) assert.equal(index[name]?.hash, sha('six'), name)
})

test('another disk, a second name or a missing copy: the file is read again', async (t) => {
  const box = sandbox()

  t.after(box.done)
  for (const name of ['disk.txt', 'names.txt', 'copy.txt']) box.write(name, `old ${name}`)
  later(t, 10_000)
  await round(box, () => {})
  box.write('disk.txt', 'new disk.txt')
  linkSync(path.join(box.root, 'names.txt'), path.join(box.dir, 'second'))
  hideChange(box, 'disk.txt', { dev: 1 })
  hideChange(box, 'names.txt', { nlink: 1 })
  rmSync(blobPath(box.vault, sha('old copy.txt')))
  const { index } = await start(box)

  assert.equal(index['disk.txt']?.hash, sha('new disk.txt'))
  assert.equal(index['names.txt']?.hash, undefined)
  assert.equal(index['names.txt']?.skip, 'hardlink')
  assert.equal(index['copy.txt']?.hash, sha('old copy.txt'))
  assert.equal(readFileSync(blobPath(box.vault, sha('old copy.txt')), 'utf8'), 'old copy.txt')
})

test('a name that changed only its case, as macOS and Windows allow, is not the old file', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('Readme.md', 'one')
  later(t, 10_000)
  await round(box, () => {})
  renameSync(path.join(box.root, 'Readme.md'), path.join(box.root, 'case-swap'))
  renameSync(path.join(box.root, 'case-swap'), path.join(box.root, 'README.md'))
  const index = readIndex(box)
  const stat = statSync(path.join(box.root, 'README.md'))

  index['Readme.md'] = { ...index['Readme.md'], ctimeMs: stat.ctimeMs, hash: sha('stale') }
  writeFileSync(indexFile(box), JSON.stringify(index))
  const begun = await start(box)

  assert.deepEqual(Object.keys(begun.index), ['README.md'])
  assert.equal(begun.index['README.md']?.hash, sha('one'))
})

test('a file written after the scan saw it keeps its real content and is not trusted later', async (t) => {
  const box = sandbox()

  t.after(box.done)
  box.write('a.txt', 'one')
  later(t, 10_000)
  const { index } = await start(
    box,
    { totalUsed: 0 },
    {
      free: () => {
        box.write('a.txt', 'three')

        return plenty.free()
      },
    },
  )

  assert.equal(index['a.txt']?.hash, sha('three'))
  assert.equal(index['a.txt']?.settled, undefined)
})

test('a file written while it is read is not kept half and half', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const file = box.write('a.txt', 'one')
  let calls = 0
  const copied = await copyIn(box.vault, file, 100, () => {
    calls += 1
    if (calls === 2) return Promise.resolve(true)
    appendFileSync(file, ' more')

    return Promise.resolve(true)
  })

  assert.deepEqual(copied, { skip: 'no_copy' })
})

/** A generator that repeats: the same operations on every run. */
function seeded(seed: number) {
  let state = seed

  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0

    return (state >>> 8) % below
  }
}

test('undo after random work puts every file back, byte for byte', async (t) => {
  const box = await realBox()
  const pick = seeded(20_261_225)
  const budget = { totalUsed: 0, folders: new Map<string, number>() }
  const old = new Date(Date.now() - 86_400_000)
  const files = new Map<string, { data: string; mode: number }>()
  const abs = (rel: string) => path.join(box.root, rel)
  const data = () => String.fromCharCode(97 + pick(26)).repeat(5 + pick(2))
  const put = (rel: string, text: string) => {
    box.write(rel, text)
    files.set(rel, { data: text, mode: statSync(abs(rel)).mode & 0o777 })
  }
  const names = () => [...files.keys()]
  const work = () => {
    const rel = names()[pick(files.size)]

    switch (pick(7)) {
      case 0:
        put(`d${String(pick(4))}/n${String(pick(1000))}`, data())
        break
      case 1:
        rmSync(abs(rel))
        files.delete(rel)
        break
      case 2: {
        const to = `d${String(pick(4))}/r${String(pick(1000))}`

        mkdirSync(path.dirname(abs(to)), { recursive: true })
        renameSync(abs(rel), abs(to))
        files.set(to, files.get(rel)!)
        files.delete(rel)
        break
      }
      case 3:
        put(rel, data())
        utimesSync(abs(rel), old, old)
        break
      case 4: {
        const swap = path.join(box.dir, 'swap')

        writeFileSync(swap, data())
        utimesSync(swap, old, old)
        files.set(rel, { data: readFileSync(swap, 'utf8'), mode: statSync(swap).mode & 0o777 })
        renameSync(swap, abs(rel))
        break
      }
      case 5:
        rmSync(abs(rel))
        put(rel, data())
        break
      default:
        put(rel, data())
        chmodSync(abs(rel), 0o600)
        files.set(rel, { ...files.get(rel)!, mode: 0o600 })
    }
  }
  const same = async (expected: typeof files) => {
    const { entries } = await walk(box.root)
    const there = Object.keys(entries).filter((rel) => entries[rel].kind === 'file')

    assert.deepEqual(there.sort(), [...expected.keys()].sort())
    for (const rel of there) assert.equal(readFileSync(abs(rel), 'utf8'), expected.get(rel)!.data)
  }

  t.after(box.done)
  symlinkSync('.', abs('loop'), 'dir')
  for (let i = 0; i < 40; i += 1) put(`d${String(i % 4)}/f${String(i)}`, data())
  for (let turns = 0; turns < 25; turns += 1) {
    // Half of the scans find the files settled, so earlier copies are used.
    later(t, pick(2) * 10_000)
    const begun = await start(box, budget)
    const before = new Map(files)

    for (let i = 0; i <= pick(12); i += 1) work()
    const record = await end(
      box.folder,
      [box.base],
      budget,
      { begun, turn: { ...turn, turnKey: String(turns) }, flags: [] },
      { ...plenty, now: () => turns + 1 },
    )

    if (!record || pick(2) === 0) continue
    const undone = await undoTurn({ folder: box.folder, checkpointId: record.id })

    assert.deepEqual(undone.skipped, [])
    for (const item of undone.trash) rmSync(abs(item.rel))
    files.clear()
    for (const [rel, file] of before) files.set(rel, file)
    await same(files)
    for (const { rel } of record.files.filter((file) => file.before))
      assert.equal(statSync(abs(rel)).mode & 0o777, before.get(rel)!.mode, rel)
  }
  await same(files)
})
