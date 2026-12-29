import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import {
  link,
  lutimes,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { DISK_AREAS } from '../../../../shared/mexerica/disk-space.ts'

import { AREA_PATHS } from './areas.ts'
import { analyzeDisk } from './index.ts'
import { scanDisk } from './scan.ts'

const HERE = import.meta.dirname
const DAY = 86_400_000
const NOW = Date.parse('2026-12-28T12:00:00Z')
let home = ''

async function put(file: string, days: number, size = 64 * 1024) {
  const target = path.join(home, file)

  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, Buffer.alloc(size, 1))
  const at = new Date(NOW - days * DAY)

  await utimes(target, at, at)

  return target
}

async function age(folder: string, days: number) {
  const at = new Date(NOW - days * DAY)

  for (const each of await readdir(path.join(home, folder), {
    recursive: true,
    withFileTypes: true,
  }))
    if (each.isDirectory()) await utimes(path.join(each.parentPath, each.name), at, at)
  await utimes(path.join(home, folder), at, at)
}

async function snapshot() {
  const names = (await readdir(home, { recursive: true })).sort()

  return Promise.all(
    names.map(async (name) => {
      const each = await stat(path.join(home, name))

      return [name, each.size, each.mtimeMs, each.ino, each.nlink]
    }),
  )
}

before(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'disk-space-'))
  await put('.npm/_cacache/old', 30)
  await age('.npm/_cacache', 30)
  await put('Library/Caches/Homebrew/new', 1)
  await put('Library/Caches/some.app/data', 40)
  await put('Downloads/private-name.zip', 90)
  const shared = await put('.bun/install/cache/shared', 30, 1024 * 1024)

  await mkdir(path.join(home, 'project'))
  await link(shared, path.join(home, 'project/shared'))
  await put('outside/huge', 30, 4 * 1024 * 1024)
  await symlink(path.join(home, 'outside'), path.join(home, '.npm/_cacache/link'))
  const linked = new Date(NOW - 30 * DAY)

  await lutimes(path.join(home, '.npm/_cacache/link'), linked, linked)
  await symlink(path.join(home, 'outside'), path.join(home, '.ollama'))
  await age('.npm/_cacache', 30)
})

after(async () => {
  await rm(home, { recursive: true, force: true })
})

const scan = (options = {}) => scanDisk(home, { now: () => NOW, minBytes: 1, ...options })

test('the analysis can only list folders and read sizes and dates', () => {
  const allowed = new Set(['node:os', 'node:path', 'node:fs/promises'])

  for (const file of readdirSync(HERE).filter((name) => !name.endsWith('.test.ts'))) {
    const source = readFileSync(path.join(HERE, file), 'utf8')

    assert.doesNotMatch(
      source,
      /\bimport\s*\(|\brequire\b|\bprocess\b|\beval\b|\bFunction\b/u,
      file,
    )
    for (const [, names, from] of source.matchAll(
      /^import (?!type )([\s\S]*?) from '([^']+)'/gmu,
    )) {
      if (!from?.startsWith('.')) assert.ok(allowed.has(from ?? ''), `${file} imports ${from}`)
      if (from === 'node:fs/promises') assert.equal(names, '{ lstat, readdir, statfs }')
    }
  }
})

test('nothing on the disk changes', async () => {
  const start = await snapshot()

  await scan()
  assert.deepEqual(await snapshot(), start)
})

test('each area says why, how old and how much, without names or paths', async () => {
  const report = await scan()
  const by = new Map(report.items.map((item) => [item.id, item]))

  assert.equal(by.get('npm')?.verdict, 'again')
  assert.equal(by.get('npm')?.idleDays, 30)
  assert.equal(by.get('homebrew')?.verdict, 'recent')
  assert.equal(by.get('otherCaches')?.verdict, 'ask')
  assert.equal(by.get('downloads')?.verdict, 'ask')
  assert.ok(report.totalBytes > 0 && report.freeBytes > 0)
  assert.doesNotMatch(JSON.stringify(report), /private-name|some\.app|disk-space-|\//u)
})

test('links are not followed, and a file kept elsewhere gives nothing back', async () => {
  const report = await scan()
  const bytes = (id: string) => report.items.find((item) => item.id === id)?.bytes ?? 0

  assert.ok(bytes('npm') < 1024 * 1024)
  assert.equal(bytes('ollama'), 0)
  assert.ok(bytes('bun') < 1024 * 1024)
})

test('out of time, it never calls an area idle', async () => {
  let clock = NOW
  const report = await scan({
    now: () => {
      clock += 5

      return clock
    },
    budgetMs: 60,
  })

  assert.ok(report.items.filter((item) => item.partial).every((item) => item.verdict !== 'again'))
})

test('every area has a place, and none leaves the home', () => {
  assert.deepEqual(Object.keys(AREA_PATHS).sort(), Object.keys(DISK_AREAS).sort())
  for (const { paths } of Object.values(AREA_PATHS))
    for (const each of paths) assert.ok(!path.isAbsolute(each) && !each.includes('..'))
})

test('two requests at once share one analysis', async () => {
  let runs = 0
  const one = () => {
    runs += 1

    return scan()
  }

  await Promise.all([analyzeDisk(one), analyzeDisk(one)])
  assert.equal(runs, 1)
})
