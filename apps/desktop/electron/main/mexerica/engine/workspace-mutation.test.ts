import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { compareAndSwapWorkspace, workspaceMutation } from './workspace-mutation.ts'
import { mutationPackage } from './workspace-mutation-package.ts'

import type { TestContext } from 'node:test'

const linux = { skip: process.platform !== 'linux' || process.arch !== 'x64' }
const signal = new AbortController().signal
const state = (text: string, mode = 0o640) => ({ text, mode })
const packageScript = fileURLToPath(
  new URL('../../../../local-runtime/mexerica/engine/mutation-package.mjs', import.meta.url),
)

async function fixture(t: TestContext) {
  const base = await mkdtemp(path.join(await realpath(tmpdir()), 'workspace-mutation-'))
  const root = path.join(base, 'selected')
  const directory = path.join(base, 'resources')

  t.after(() => rm(base, { recursive: true, force: true }))
  await mkdir(root)
  await mkdir(directory)
  await promisify(execFile)(process.execPath, [packageScript, directory], {
    env: { ELECTRON_RUN_AS_NODE: '1' },
  })

  return {
    root,
    directory,
    base,
    inspect: (file: string, stop = signal) => workspaceMutation(directory, root, file, stop),
    swap: (
      file: string,
      before: ReturnType<typeof state> | null,
      after: typeof before,
      stop = signal,
    ) => compareAndSwapWorkspace(directory, root, file, before, after, stop),
  }
}

test(
  'real Linux worker inspects, creates, replaces, deletes and restores one text file',
  linux,
  async (t) => {
    const { root, inspect, swap } = await fixture(t)
    const file = 'docs/file.txt'
    const original = state('\uFEFFolá 🌱\r\n')
    const edited = state('novo\n', 0o751)

    await assert.rejects(swap(file, null, original))
    await mkdir(path.join(root, 'docs'))
    assert.equal(await inspect(file), null)
    await swap(file, null, original)
    assert.deepEqual(await inspect(file), original)
    await swap(file, original, edited)
    assert.equal((await stat(path.join(root, file))).mode & 0o777, edited.mode)
    assert.equal(await readFile(path.join(root, file), 'utf8'), edited.text)
    await swap(file, edited, null)
    assert.equal(await inspect(file), null)
    await swap(file, null, original)
    assert.deepEqual(await inspect(file), original)
    await swap(file, original, edited)
    await swap(file, edited, original)
    assert.deepEqual(await inspect(file), original)
    assert.deepEqual(await readdir(path.join(root, 'docs')), ['file.txt'])
  },
)

test(
  'refuses a missing, aliased or modified native package without touching the file',
  linux,
  async (t) => {
    const { directory, root, inspect, swap } = await fixture(t)
    const addon = path.join(directory, mutationPackage.native.file)
    const moved = path.join(directory, 'original.node')
    const established = state('original')

    await swap('file', null, established)
    await rename(addon, moved)
    await assert.rejects(inspect('file'))
    await symlink(moved, addon)
    await assert.rejects(inspect('file'))
    await rm(addon)
    await link(moved, addon)
    await assert.rejects(inspect('file'))
    await rm(addon)
    await writeFile(addon, Buffer.alloc((await stat(moved)).size), { mode: 0o444 })
    await assert.rejects(swap('file', established, null))
    assert.equal(await readFile(path.join(root, 'file'), 'utf8'), established.text)
  },
)

test(
  'refuses stale content, stale mode and exclusive creation over an existing file',
  linux,
  async (t) => {
    const { inspect, swap } = await fixture(t)
    const original = state('original')

    await swap('file', null, original)
    await assert.rejects(swap('file', state('stale'), null))
    await assert.rejects(swap('file', state(original.text, 0o600), state('edited')))
    await assert.rejects(swap('file', null, state('edited')))
    assert.deepEqual(await inspect('file'), original)
    const results = await Promise.allSettled([
      swap('file', original, state('first')),
      swap('file', original, state('second')),
    ])

    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    const winner = results[0].status === 'fulfilled' ? 'first' : 'second'

    assert.deepEqual(await inspect('file'), state(winner))
  },
)

test('blocks private paths, traversal, links, directories and special files', linux, async (t) => {
  const { base, root, inspect, swap } = await fixture(t)
  const outside = path.join(base, 'outside')

  await writeFile(outside, 'intacto')
  await symlink(outside, path.join(root, 'symbolic'))
  await link(outside, path.join(root, 'hard'))
  await symlink(base, path.join(root, 'redirect'))
  await mkdir(path.join(root, 'folder'))
  const server = net.createServer()
  const socket = path.join(root, 'socket')

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(socket, resolve)
  })
  t.after(() => server.close())
  for (const file of [
    '.',
    '../outside',
    '/outside',
    'folder/../outside',
    'folder\\outside',
    'symbolic',
    'hard',
    'redirect/outside',
    'socket',
    'folder',
    '.Git/config',
    '.ｇｉｔ/config',
    'folder/.ssh/key',
    'folder/.env.test',
    '.pi/settings.json',
    '.claude/settings.json',
    '.npmrc',
    '.mexerica/store',
  ]) {
    await assert.rejects(inspect(file), file)
    await assert.rejects(swap(file, null, state('recusado')), file)
  }
  assert.equal(await readFile(outside, 'utf8'), 'intacto')
})

test(
  'enforces UTF-8 bytes, regular permission bits, cancellation and worker integrity',
  linux,
  async (t) => {
    const { directory, root, inspect, swap } = await fixture(t)
    const boundary = state('é'.repeat(16_384))

    await swap('max', null, boundary)
    assert.deepEqual(await inspect('max'), boundary)
    await assert.rejects(swap('max', boundary, state(`${boundary.text}a`)))
    await assert.rejects(swap('nul', null, state('not\0text')))
    await assert.rejects(swap('surrogate', null, state('\ud800')))
    await assert.rejects(swap('setuid', null, state('text', 0o4644)))

    await writeFile(path.join(root, 'oversized'), Buffer.alloc(32_769, 65))
    await writeFile(path.join(root, 'binary'), Buffer.from([0xc0, 0xaf]))
    await writeFile(path.join(root, 'privileged'), 'text')
    await chmod(path.join(root, 'privileged'), 0o4644)
    await assert.rejects(inspect('oversized'))
    await assert.rejects(inspect('binary'))
    await assert.rejects(inspect('privileged'))
    await assert.rejects(swap('max', boundary, null, AbortSignal.abort()))
    assert.deepEqual(await inspect('max'), boundary)

    const worker = path.join(directory, 'mutation-worker.mjs')

    await chmod(worker, 0o644)
    await writeFile(worker, 'process.exit(0)')
    await assert.rejects(inspect('max'))
  },
)
