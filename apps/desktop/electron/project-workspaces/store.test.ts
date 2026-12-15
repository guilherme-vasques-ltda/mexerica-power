// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { commandDraft, Commands } from './commands.ts'
import { JsonStore, object, RecentReads, Serial } from './store.ts'

test('writes atomic private versioned settings and rejects malformed data', async (t) => {
  const tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-store-')))

  t.after(() => rm(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, 'scope', 'commands.json')
  const make = () =>
    new JsonStore<{ version: 1; count: number }>(
      file,
      () => ({ version: 1, count: 0 }),
      (value): value is { version: 1; count: number } =>
        object(value) && value.version === 1 && typeof value.count === 'number',
    )
  const store = make()
  const queue = new Serial()

  await Promise.all(
    Array.from({ length: 10 }, () =>
      queue.run('scope', async () => {
        await Promise.resolve()
        store.update((data) => {
          data.count++
        })
      }),
    ),
  )
  assert.deepEqual(make().read(), { version: 1, count: 10 })
  assert.deepEqual(await readdir(path.dirname(file)), ['commands.json'])
  if (process.platform !== 'win32') {
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    assert.equal((await stat(path.dirname(file))).mode & 0o777, 0o700)
  }
  await writeFile(file, '{')
  assert.throws(() => store.read(), SyntaxError)
  await writeFile(file, '{"version":2,"count":5}')
  assert.throws(() => store.update(() => {}), /format/)
  assert.equal(await readFile(file, 'utf8'), '{"version":2,"count":5}')
})

test('saved commands validate executables, argument limits and directories and store a fixed schema', async (t) => {
  const tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-commands-')))

  t.after(() => rm(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, 'team-a', 'project.json')
  const draft = {
    name: ' Frontend ',
    executable: 'pnpm',
    args: ['dev'],
    cwd: 'apps/site',
    keepRunning: true,
    autoStart: false,
  }
  const commands = new Commands(file)

  for (const change of [
    { executable: 'bash' },
    { executable: 'powershell.exe' },
    { executable: '../node' },
    { executable: 'node', args: ['--eval', 'x'] },
    { args: ['a\0b'] },
    { cwd: 'C:\\Windows' },
    { name: '' },
    { args: Array(65).fill('x') },
  ])
    assert.throws(() => commandDraft({ ...draft, ...change }))
  const saved = commands.save(commandDraft({ ...draft, env: { KEY: 'secret' }, output: 'secret' }))

  assert.equal(saved.name, 'Frontend')
  assert.deepEqual(new Commands(file).list(), [saved])
  assert.deepEqual(new Commands(path.join(tmp, 'team-b', 'project.json')).list(), [])
  const json = await readFile(file, 'utf8')

  assert.doesNotMatch(json, /env|output|secret/)
})

test('a corrupt command file opens empty and is preserved before saving a replacement', async (t) => {
  const tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-corrupt-store-')))

  t.after(() => rm(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, 'commands.json')
  const commands = new Commands(file)

  await writeFile(file, '{truncated')
  assert.deepEqual(commands.list(), [])
  const saved = commands.save({
    name: 'Test',
    executable: 'node',
    args: ['server.js', '-p', '3000'],
    cwd: '.',
    autoStart: false,
    keepRunning: false,
  })

  assert.deepEqual(commands.list(), [saved])
  const backup = (await readdir(tmp)).find((name) => name.startsWith('commands.json.corrupt-'))

  assert.ok(backup)
  assert.equal(await readFile(path.join(tmp, backup), 'utf8'), '{truncated')
})

test('coalesces reads briefly and retries immediately after a rejected lookup', async () => {
  let now = 0
  let loads = 0
  const cache = new RecentReads<number>(() => now)
  const load = () => Promise.resolve(++loads)

  assert.deepEqual(
    await Promise.all([cache.read('workspace', load), cache.read('workspace', load)]),
    [1, 1],
  )
  now = 1999
  assert.equal(await cache.read('workspace', load), 1)
  now = 2000
  assert.equal(await cache.read('workspace', load), 2)
  await assert.rejects(cache.read('unavailable', () => Promise.reject(new Error('missing'))))
  assert.equal(await cache.read('unavailable', load), 3)
})
