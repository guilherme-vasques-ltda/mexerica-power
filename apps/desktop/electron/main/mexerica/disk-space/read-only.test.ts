import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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
import { diskAnalyzer } from './index.ts'
import { startScan } from './scan.ts'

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

// Only the content's date can be set for a test, so it stands for the change time too.
const begin = (options = {}) =>
  startScan(home, { now: () => NOW, minBytes: 1, changed: (stat) => stat.mtimeMs, ...options })

async function scan(options = {}) {
  const started = await begin(options)

  await started.finished

  return started.report()
}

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

test('Git is only ever read, through the safe reader', () => {
  const source = readFileSync(path.join(HERE, 'unsent.ts'), 'utf8')

  assert.deepEqual(
    [...source.matchAll(/^import \{([\s\S]*?)\} from '([^']+)'/gmu)].map(([, names, from]) => [
      names?.match(/\w+/gu),
      from,
    ]),
    [
      [
        ['gitStatusRecords', 'inspectGitLarge', 'verifyGitConfig'],
        '../../../project-workspaces/git.ts',
      ],
    ],
  )
  assert.deepEqual(source.match(/'rev-[a-z]+'/gu), ["'rev-list'"])
})

test('each program counts its chats and folders, and which hold work not sent', async () => {
  const other = home

  home = await mkdtemp(path.join(tmpdir(), 'disk-programs-'))
  const git = (folder: string, ...args: string[]) =>
    execFileSync(
      // eslint-disable-next-line sonarjs/no-os-command-from-path
      'git',
      [
        '-c',
        'user.name=A',
        '-c',
        'user.email=a@example.com',
        '-C',
        path.join(home, folder),
        ...args,
      ],
      { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } },
    )
  const work = '.capy/work'

  try {
    await put('seed/file', 0)
    git('seed', 'init', '-q', '-b', 'main')
    git('seed', 'add', '.')
    git('seed', 'commit', '-qm', 'one')
    await mkdir(path.join(home, work), { recursive: true })
    for (const name of ['sent', 'changed', 'committed', 'stashed', 'filtered', 'main'])
      git('.', 'clone', '-q', path.join(home, 'seed'), path.join(home, work, name))
    await put(`${work}/changed/deep/secret-name`, 0)
    await put(`${work}/committed/more`, 0)
    git(`${work}/committed`, 'add', '.')
    git(`${work}/committed`, 'commit', '-qm', 'two')
    await put(`${work}/stashed/file`, 0, 10)
    git(`${work}/stashed`, 'stash', '-q')
    git(`${work}/filtered`, 'config', 'filter.x.clean', 'touch /tmp/never')
    await put(`${work}/no-git/file`, 0)
    // The stash of the main repository is not lost with a worktree of it.
    await put(`${work}/main/file`, 0, 10)
    git(`${work}/main`, 'stash', '-q')
    await mkdir(path.join(home, '.capy/worktrees'))
    git(`${work}/main`, 'worktree', 'add', '-q', '--detach', path.join(home, '.capy/worktrees/one'))
    await put('.codex/sessions/2026/12/01/a.jsonl', 27, 2 * 1024 * 1024)
    await put('.codex/sessions/2026/12/28/b.jsonl.zst', 0)
    await put('.codex/other', 1, 2 * 1024 * 1024)
    await put('.claude/projects/p/a.jsonl', 27, 2 * 1024 * 1024)
    await put('.claude/projects/p/a/subagents/b.jsonl', 27)
    await age(`${work}/sent`, 30)
    for (const each of await readdir(path.join(home, work, 'sent'), { recursive: true })) {
      const at = new Date(NOW - 30 * DAY)

      await utimes(path.join(home, work, 'sent', each), at, at)
    }
    await utimes(path.join(home, work, 'sent'), new Date(0), new Date(0))
    const start = await snapshot()
    const done = await begin()

    await done.finished
    const report = await done.report()

    assert.deepEqual(await snapshot(), start)
    assert.deepEqual(done.unsentFolders(), {
      capyWork: ['changed', 'committed', 'main', 'stashed'].map((name) => `${work}/${name}`),
    })
    const parts = Object.fromEntries(report.items.map((item) => [item.id, item.parts]))

    assert.deepEqual(parts.capyWork, { total: 7, idle: 1, outside: 1, unsent: 4, unsure: 1 })
    assert.deepEqual(parts.capyWorktrees, { total: 1, idle: 0, outside: 0, unsent: 0, unsure: 0 })
    assert.deepEqual(parts.codexChats, { total: 2, idle: 1 })
    assert.deepEqual(parts.claudeChats, { total: 1, idle: 1 })
    assert.equal(parts.codex, undefined)
    const codex = report.items.find((item) => item.id === 'codex')!

    assert.ok(codex.bytes < 2.5 * 1024 * 1024)
    assert.doesNotMatch(JSON.stringify(report), /secret-name|committed|no-git|\//u)
  } finally {
    await rm(home, { recursive: true, force: true })
    home = other
  }
})

test('stopped or still going, it never calls an area idle nor says it finished', async () => {
  let reads = 0
  const report = await scan({
    stop: () => {
      reads += 1

      return reads > 40
    },
  })

  assert.ok(report.measured < report.places)
  assert.ok(report.items.filter((item) => item.partial).every((item) => item.verdict !== 'again'))
})

test('every area has a place, and none leaves the home', () => {
  assert.deepEqual(Object.keys(AREA_PATHS).sort(), Object.keys(DISK_AREAS).sort())
  for (const { paths } of Object.values(AREA_PATHS))
    for (const each of paths) assert.ok(!path.isAbsolute(each) && !each.includes('..'))
})

test('one analysis answers in parts, for everyone who asks, until it ends', async () => {
  let runs = 0
  let end = () => {}
  const analyze = diskAnalyzer(
    async () => {
      runs += 1
      const id = runs
      const real = await begin()
      let done = false
      const finished = new Promise<void>((resolve) => {
        end = () => {
          done = true
          resolve()
        }
      })

      return {
        id,
        finished,
        unsentFolders: () => ({ capyWork: ['here'] }),
        ready: () => ({ npm: { paths: ['.npm/_cacache'], bytes: 1 } }),
        report: async () => ({
          ...(await real.report()),
          scan: id,
          places: 2,
          measured: done ? 2 : 1,
        }),
      }
    },
    { stepMs: 5 },
  )
  const [one, two] = await Promise.all([analyze(), analyze()])

  assert.deepEqual([one.scan, two.scan, one.measured, runs], [1, 1, 1, 1])
  assert.equal((await analyze(1)).measured, 1)
  end()
  assert.equal((await analyze(1)).measured, 2)
  assert.equal((await analyze(1)).scan, 1)
  assert.deepEqual(await analyze.unsentFolders(1), { capyWork: ['here'] })
  assert.deepEqual(await analyze.unsentFolders(9), {})
  assert.deepEqual(await analyze.ready(1), { npm: { paths: ['.npm/_cacache'], bytes: 1 } })
  assert.deepEqual(await analyze.ready(9), {})
  assert.equal((await analyze()).scan, 2)
  assert.equal(runs, 2)
})

test('it stops when nobody asks any more', async () => {
  let stop = () => false
  const analyze = diskAnalyzer(
    async (left) => {
      stop = left

      return begin()
    },
    { stepMs: 1, leftMs: 500 },
  )

  await analyze()
  assert.equal(stop(), false)
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.equal(stop(), true)
})
