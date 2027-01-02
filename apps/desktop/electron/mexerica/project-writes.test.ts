import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { mexericaProjectFiles } from '../../../runtime/image/mexerica/project-files/server.mjs'
import { digestOf } from '../../../runtime/image/mexerica/project-files/write.mjs'

import { refreshCopy } from './project-copy-core.ts'
import { bringFiles, bringList, listWrites, saveWrites } from './project-writes-core.ts'

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'mexerica-writes-')))

test.after(() => rmSync(scratch, { recursive: true, force: true }))
const key = { owner: 'a'.repeat(32), teamId: 'team', projectId: 'project' }

async function world() {
  const root = mkdtempSync(path.join(scratch, 'w-'))
  const data = path.join(root, 'data')
  const repo = path.join(root, 'shop')
  const git = (...args: string[]) =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path
    execFileSync('git', [
      '-C',
      repo,
      '-c',
      'user.email=t@example.com',
      '-c',
      'user.name=t',
      '-c',
      'maintenance.auto=false',
      ...args,
    ]).toString()
  const put = (name: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), text)
  }
  const read = (name: string) => readFileSync(path.join(repo, name), 'utf8')
  const sources = [{ name: 'shop', path: repo }]

  mkdirSync(data, { recursive: true })
  put('shop/app.js', 'rate = 10\n')
  put('shop/other.js', 'old\n')
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'one')
  await refreshCopy(data, key, sources)
  const of = (kind: string) => path.join(data, kind, key.owner, key.teamId, key.projectId)
  /** What a turn of request `id` prepares. */
  const agent = (id: string) => {
    const saved = of('mexerica-project-saved')
    const staging = path.join(of('mexerica-project-staging'), id)

    mkdirSync(saved, { recursive: true })
    mkdirSync(staging, { recursive: true })
    const files = mexericaProjectFiles(of('mexerica-project-copies'), (text: string) => text, {
      saved,
      staging,
    })

    return (name: string, content: string) =>
      files.write_file!({ repo: 'shop', path: name, content })
  }
  /** The person's yes to every file of the request, as it was shown. */
  const yes = async (id: string) => {
    const [request] = await listWrites(data, key, [id])

    return saveWrites(data, key, id, request!.changes)
  }
  const bring = async () => {
    const list = await bringList(data, key, sources)

    return bringFiles(data, key, sources, list)
  }

  return { root, data, repo, git, put, read, sources, of, agent, yes, bring }
}

test('saving leaves the folder alone; only bringing writes it, and only once', async () => {
  const w = await world()
  const write = w.agent('m1')

  write('app.js', 'rate = 8\n')
  write('docs/new.md', 'new\n')
  await w.yes('m1')
  assert.equal(w.read('app.js'), 'rate = 10\n')
  assert.equal(w.git('status', '--porcelain'), '')

  assert.deepEqual((await w.bring()).brought.sort(), ['shop/app.js', 'shop/docs/new.md'])
  assert.equal(w.read('app.js'), 'rate = 8\n')
  assert.equal(w.read('docs/new.md'), 'new\n')
  assert.deepEqual(await bringList(w.data, key, w.sources), [])
})

test('what the person has not kept in history is never replaced', async () => {
  const cases: [string, (w: Awaited<ReturnType<typeof world>>) => void, string][] = [
    ['edited', (w) => w.put('shop/app.js', 'mine\n'), 'unsaved'],
    [
      'staged',
      (w) => {
        w.put('shop/app.js', 'mine\n')
        w.git('add', 'app.js')
        w.put('shop/app.js', 'rate = 10\n')
      },
      'unsaved',
    ],
    [
      'hidden from status',
      (w) => {
        w.git('update-index', '--assume-unchanged', 'app.js')
        w.put('shop/app.js', 'mine\n')
      },
      'unsaved',
    ],
    ['deleted', (w) => rmSync(path.join(w.repo, 'app.js')), 'unsaved'],
    [
      'committed after the request',
      (w) => {
        w.put('shop/app.js', 'newer\n')
        w.git('commit', '-qam', 'two')
      },
      'changed',
    ],
  ]

  for (const [label, change, refusal] of cases) {
    const w = await world()

    w.agent('m1')('app.js', 'rate = 8\n')
    await w.yes('m1')
    change(w)
    const before = existsSync(path.join(w.repo, 'app.js')) ? w.read('app.js') : null
    const [file] = await bringList(w.data, key, w.sources)

    assert.equal(file!.refusal, refusal, label)
    assert.deepEqual((await w.bring()).brought, [], label)
    assert.equal(existsSync(path.join(w.repo, 'app.js')) ? w.read('app.js') : null, before, label)
  }
})

test('a new file never lands on one already there', async () => {
  const w = await world()

  w.agent('m1')('note.md', 'from the Agent\n')
  await w.yes('m1')
  w.put('shop/note.md', 'mine\n')
  assert.deepEqual((await w.bring()).kept, ['shop/note.md'])
  assert.equal(w.read('note.md'), 'mine\n')
})

test('a link in the folder pointing outside is refused', async () => {
  const w = await world()

  w.put('outside/x.js', 'outside\n')
  const write = w.agent('m1')

  write('app.js', 'rate = 8\n')
  write('lib/x.js', 'inside\n')
  await w.yes('m1')
  rmSync(path.join(w.repo, 'app.js'))
  symlinkSync(path.join(w.root, 'outside/x.js'), path.join(w.repo, 'app.js'))
  symlinkSync(path.join(w.root, 'outside'), path.join(w.repo, 'lib'))
  assert.deepEqual((await w.bring()).brought, [])
  assert.equal(readFileSync(path.join(w.root, 'outside/x.js'), 'utf8'), 'outside\n')
})

test('a saved file swapped after the yes does not reach the folder', async () => {
  const w = await world()

  w.agent('m1')('app.js', 'rate = 8\n')
  await w.yes('m1')
  writeFileSync(path.join(w.of('mexerica-project-saved'), 'shop/app.js'), 'swapped\n')
  assert.equal((await bringList(w.data, key, w.sources))[0]!.refusal, 'swapped')
  assert.deepEqual((await w.bring()).brought, [])
  assert.equal(w.read('app.js'), 'rate = 10\n')
})

test('once the person keeps it, a later change of the same file can be brought too', async () => {
  const w = await world()

  w.agent('m1')('app.js', 'rate = 8\n')
  await w.yes('m1')
  await w.bring()
  w.git('commit', '-qam', 'kept')
  await refreshCopy(w.data, key, w.sources)
  w.agent('m2')('app.js', 'rate = 7\n')
  await w.yes('m2')
  assert.deepEqual((await w.bring()).brought, ['shop/app.js'])
  assert.equal(w.read('app.js'), 'rate = 7\n')
})

test('a yes saves only what was shown, new and original', async () => {
  const w = await world()
  const write = w.agent('m1')

  write('app.js', 'rate = 8\n')
  write('other.js', 'new\n')
  const [request] = await listWrites(w.data, key, ['m1'])

  writeFileSync(path.join(w.of('mexerica-project-staging'), 'm1/shop/app.js'), 'swapped\n')
  mkdirSync(path.join(w.of('mexerica-project-saved'), 'shop'), { recursive: true })
  writeFileSync(path.join(w.of('mexerica-project-saved'), 'shop/other.js'), 'meanwhile\n')
  assert.deepEqual(await saveWrites(w.data, key, 'm1', request!.changes), {
    saved: [],
    dropped: ['shop/app.js', 'shop/other.js'],
  })
  assert.equal(existsSync(path.join(w.of('mexerica-project-saved'), 'shop/app.js')), false)
})

test('a request takes no more changes once it was listed', async () => {
  const w = await world()
  const write = w.agent('m1')

  write('app.js', 'rate = 8\n')
  await listWrites(w.data, key, ['m1'])
  assert.throws(() => write('other.js', 'late\n'))
  const [request] = await listWrites(w.data, key, ['m1'])

  assert.deepEqual(
    request!.changes.map((change) => change.key),
    ['shop/app.js'],
  )
})

test('bringing never writes git files, env files or a repository inside the folder', async () => {
  const w = await world()
  const saved = w.of('mexerica-project-saved')
  const names = ['shop/.git/hooks/post-checkout', 'shop/.env', 'shop/inner/x.js']
  const origins: Record<string, { from: null; to: string }> = {}

  mkdirSync(path.join(w.repo, 'inner/.git'), { recursive: true })
  for (const name of names) {
    mkdirSync(path.dirname(path.join(saved, name)), { recursive: true })
    writeFileSync(path.join(saved, name), 'planted\n')
    origins[name] = { from: null, to: digestOf('planted\n') }
  }
  writeFileSync(path.join(saved, '.mexerica-origin.json'), JSON.stringify(origins))
  const list = await bringList(w.data, key, w.sources)

  assert.deepEqual(
    list.map((file) => file.refusal),
    ['unsafe', 'unsafe', 'unsafe'],
  )
  assert.deepEqual((await w.bring()).brought, [])
  assert.equal(existsSync(path.join(w.repo, '.env')), false)
  assert.equal(existsSync(path.join(w.repo, 'inner/x.js')), false)
})

test('a folder with Windows line endings keeps them', async () => {
  const w = await world()

  w.git('config', 'core.autocrlf', 'true')
  w.put('shop/app.js', 'rate = 10\r\n')
  w.agent('m1')('app.js', 'rate = 8\n')
  await w.yes('m1')
  assert.deepEqual((await w.bring()).brought, ['shop/app.js'])
  assert.equal(w.read('app.js'), 'rate = 8\r\n')
})
