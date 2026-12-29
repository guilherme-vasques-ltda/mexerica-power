import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { AREA_PATHS } from '../disk-space/areas.ts'
import { changedAt } from '../disk-space/ready.ts'
import { startScan } from '../disk-space/scan.ts'

import { diskCleaner } from './index.ts'

import type { DiskAreaId } from '../../../../shared/mexerica/disk-space.ts'

const DAY = 86_400_000
const MB = 1024 * 1024
let home = ''
/** Folders used again today; everything else has been still for ten days. */
let used: string[] = []
let open: string[] = []

const at = (below: string) => path.join(home, below)

async function put(below: string, size = 2 * MB) {
  await mkdir(path.dirname(at(below)), { recursive: true })
  await writeFile(at(below), Buffer.alloc(size, 1))
}

const has = (below: string) =>
  readdir(path.dirname(at(below))).then(
    (names) => names.includes(path.basename(below)),
    () => false,
  )

const everything = async () => (await readdir(home, { recursive: true })).sort()

async function scan(only?: DiskAreaId[]) {
  const inodes = new Set<number>()

  for (const each of used) inodes.add((await stat(at(each))).ino)
  const started = await startScan(home, {
    only,
    now: () => Date.now() + 10 * DAY,
    changed: (each) => (inodes.has(each.ino) ? Date.now() + 10 * DAY : changedAt(each)),
  })

  await started.finished

  return started
}

async function cleaner(overrides: Partial<Parameters<typeof diskCleaner>[0]> = {}) {
  const list = (await scan()).ready()

  return diskCleaner({
    home,
    listed: (id) => Promise.resolve(id === 1 ? list : {}),
    again: async (id) => (await scan([id])).ready(),
    openPaths: () => Promise.resolve(open),
    free: () => Promise.resolve(5),
    ...overrides,
  })
}

beforeEach(async () => {
  home = await realpath(await mkdtemp(path.join(tmpdir(), 'disk-cleanup-')))
  used = []
  open = []
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

test('it removes what was approved and nothing else', async () => {
  await put('.npm/_cacache/a')
  await put('.npm/keep')
  await put('Library/Caches/go-build/b')
  await put('Downloads/mine')
  const { clean, ready } = await cleaner()

  assert.deepEqual(Object.keys(await ready(1)).sort(), ['goBuilds', 'npm'])
  assert.deepEqual(await clean(1, ['npm']), {
    items: [{ id: 'npm', result: 'removed' }],
    freeBefore: 5,
    freeAfter: 5,
  })
  assert.deepEqual(await everything(), [
    '.npm',
    '.npm/keep',
    'Downloads',
    'Downloads/mine',
    'Library',
    'Library/Caches',
    'Library/Caches/go-build',
    'Library/Caches/go-build/b',
  ])
})

test('the person’s own things are never on the list, whatever is asked for', async () => {
  const own = (Object.keys(AREA_PATHS) as DiskAreaId[]).filter((id) => !AREA_PATHS[id].remove)

  for (const id of own) await put(`${AREA_PATHS[id].paths[0]!}/one/two`)
  const before = await everything()
  const { clean, ready } = await cleaner()

  assert.deepEqual(await ready(1), {})
  assert.equal(await clean(1, own), null)
  assert.equal(await clean(9, ['npm']), null)
  assert.deepEqual(await everything(), before)
  for (const id of ['downloads', 'otherCaches', 'capyWork', 'codexChats', 'podman', 'maven'])
    assert.ok(own.includes(id as DiskAreaId), id)
})

test('only the idle folders of an area go, each on its own', async () => {
  const builds = 'Library/Developer/Xcode/DerivedData'

  await put(`${builds}/old/x`)
  await put(`${builds}/new/deep/x`)
  await put(`${builds}/loose-file`)
  used = [`${builds}/new/deep/x`]
  const { clean } = await cleaner()

  assert.deepEqual((await clean(1, ['xcodeBuilds']))?.items, [
    { id: 'xcodeBuilds', result: 'removed' },
  ])
  assert.deepEqual((await readdir(at(builds))).sort(), ['loose-file', 'new'])
})

test('what was used after the list was made stays', async () => {
  await put('.npm/_cacache/a')
  const { clean } = await cleaner()

  used = ['.npm/_cacache/a']
  assert.equal((await clean(1, ['npm']))?.items[0]?.result, 'changed')
  assert.ok(await has('.npm/_cacache/a'))
})

test('what a program has open stays, also when it opens it at the last moment', async () => {
  await put('.npm/_cacache/a')
  open = [at('.npm/_cacache/a')]
  const early = await cleaner()

  assert.equal((await early.clean(1, ['npm']))?.items[0]?.result, 'open')
  let asked = 0
  const late = await cleaner({
    openPaths: async () => {
      asked += 1
      if (asked === 1) return []
      const [aside] = await readdir(at('.npm'))

      return [at(`.npm/${aside!}/a`)]
    },
  })

  assert.equal((await late.clean(1, ['npm']))?.items[0]?.result, 'open')
  assert.deepEqual(await readdir(at('.npm')), ['_cacache'])
  assert.ok(await has('.npm/_cacache/a'))
})

test('when it cannot tell what is open, everything stays', async () => {
  await put('.npm/_cacache/a')
  const { clean } = await cleaner({ openPaths: () => Promise.reject(new Error('no lsof')) })

  assert.equal((await clean(1, ['npm']))?.items[0]?.result, 'failed')
  assert.ok(await has('.npm/_cacache/a'))
})

test('links are removed as links, and a folder reached through one is left alone', async () => {
  await put('outside/mine')
  await put('.npm/_cacache/a')
  await symlink(at('outside'), at('.npm/_cacache/link'))
  await link(at('outside/mine'), at('.npm/_cacache/hard'))
  await put('elsewhere/registry/b')
  await symlink(at('elsewhere'), at('.cargo'))
  const { clean } = await cleaner({
    again: () =>
      Promise.resolve({
        npm: { paths: ['.npm/_cacache'], bytes: 1 },
        cargo: { paths: ['.cargo/registry'], bytes: 1 },
      }),
    listed: () =>
      Promise.resolve({
        npm: { paths: ['.npm/_cacache'], bytes: 1 },
        cargo: { paths: ['.cargo/registry'], bytes: 1 },
      }),
  })

  assert.deepEqual((await clean(1, ['npm', 'cargo']))?.items, [
    { id: 'npm', result: 'removed' },
    { id: 'cargo', result: 'failed' },
  ])
  assert.equal((await readFile(at('outside/mine'))).length, 2 * MB)
  assert.ok(await has('elsewhere/registry/b'))
})

test('read-only modules go, and a removal cut short is finished by the next', async () => {
  await put('go/pkg/mod/one/file')
  await chmod(at('go/pkg/mod/one'), 0o555)
  await put('go/pkg/mod/two/file')
  await rename(at('go/pkg/mod/two'), at('go/pkg/.mexerica-removing-half'))
  const cut = '.mexerica-removing-00000000-0000-4000-8000-000000000000'

  await put(`go/pkg/${cut}/file`)
  const { clean } = await cleaner()

  assert.equal((await clean(1, ['goModules']))?.items[0]?.result, 'removed')
  assert.deepEqual(await readdir(at('go/pkg')), ['.mexerica-removing-half'])
})

test('a store that projects point into is not offered', async () => {
  await put('Library/pnpm/store/v11/files/a')
  await put('Library/pnpm/store/v11/links/b')
  await put('.bun/install/cache/a')

  assert.deepEqual(Object.keys((await scan()).ready()), ['bun'])
})

test('two cleanups never run at once', async () => {
  await put('.npm/_cacache/a')
  const { clean } = await cleaner()
  const [one, two] = await Promise.all([clean(1, ['npm']), clean(1, ['npm'])])

  assert.equal(one?.items[0]?.result, 'removed')
  assert.equal(two, null)
})

test('only this Mac’s own window can start a removal', () => {
  const root = path.join(import.meta.dirname, '../../..')
  const callers = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
    (name) =>
      name.endsWith('.ts') &&
      !name.endsWith('.test.ts') &&
      /disk-cleanup\/|from '\.\/remove\.ts'/u.test(readFileSync(path.join(root, name), 'utf8')),
  )

  assert.deepEqual(callers.sort(), [
    'main/mexerica/disk-cleanup/index.ts',
    'mexerica/specialists-cleanup.ts',
  ])
})
