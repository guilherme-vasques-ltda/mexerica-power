import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { on, once } from 'node:events'
import {
  chmod,
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { mutationPackage } from '../../../electron/main/mexerica/engine/workspace-mutation-package.ts'

import { stageMutation } from './mutation-package.mjs'

const supported = process.platform === 'linux' && process.arch === 'x64'
const linux = { skip: !supported, timeout: 10_000 }
const installed = process.env.MEXERICA_TEST_EDIT_RESOURCES
const mountTests = process.env.MEXERICA_TEST_MUTATION_MOUNTS === '1'
const pinnedHash = mutationPackage.native.sha256
const original = { text: 'old', mode: 0o600 }
const edited = { text: 'new', mode: 0o600 }
const refused = { ok: false }
const unknown = { unknown: true }
let build
let addon
let hook
let program

before(async () => {
  if (!supported) return
  build = await mkdtemp(path.join(await realpath(tmpdir()), 'mutation-tests-'))
  if (!installed) await stageMutation(build)
  const resources = installed ?? build

  program = await readFile(path.join(resources, mutationPackage.file))
  assert.equal(createHash('sha256').update(program).digest('hex'), mutationPackage.sha256)
  addon = path.join(resources, mutationPackage.native.file)
  assert.equal(
    createHash('sha256')
      .update(await readFile(addon))
      .digest('hex'),
    pinnedHash,
  )
  hook = path.join(build, 'race.so')
  execFileSync('/usr/bin/cc', [
    '-shared',
    '-fPIC',
    '-Wall',
    '-Wextra',
    '-Werror',
    fileURLToPath(new URL('./mutation-race.test.c', import.meta.url)),
    '-ldl',
    '-o',
    hook,
  ])
})

after(async () => {
  if (build) await rm(build, { recursive: true, force: true })
})

async function start(t, options = {}) {
  const {
    race = false,
    write = true,
    permission = true,
    allowAddon = true,
    corrupt = false,
    expectReady = true,
    probe = false,
  } = options
  const home = await mkdtemp(path.join(await realpath(tmpdir()), 'mutation-worker-'))
  const parent = path.join(home, 'selected')
  const file = path.join(parent, 'file')
  const temporary = path.join(parent, 'temp')
  const probeAddon = path.join(home, 'unverified.node')

  await mkdir(parent)
  if (probe || corrupt) {
    await copyFile(addon, probeAddon)
    if (corrupt) {
      await chmod(probeAddon, 0o600)
      const tampered = await open(probeAddon, 'r+')

      await tampered.write(Buffer.from([0]), 0, 1, 0)
      await tampered.close()
      await chmod(probeAddon, 0o400)
    }
  }

  const pinned = await open(parent)
  const native = await open(corrupt ? probeAddon : addon)
  const child = spawn(
    process.execPath,
    [
      '--jitless',
      ...(permission
        ? [
            '--permission',
            ...(allowAddon ? ['--allow-addons'] : []),
            '--allow-fs-read=/proc/self/fd/4',
            '--allow-fs-read=/proc/self/fd/5',
            '--allow-fs-read=/proc/self/fd/4/file',
            '--allow-fs-read=/proc/self/fd/4/temp',
            ...(write
              ? ['--allow-fs-write=/proc/self/fd/4/file', '--allow-fs-write=/proc/self/fd/4/temp']
              : []),
          ]
        : []),
      '--input-type=module',
      '-',
      pinnedHash,
      'file',
      'temp',
    ],
    {
      cwd: '/',
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        ...(race && { LD_PRELOAD: hook }),
        ...(probe && { MUTATION_TEST_PROBE: probeAddon }),
      },
      stdio: ['pipe', 'ignore', 'pipe', 'ipc', pinned.fd, native.fd, 'pipe', 'pipe'],
    },
  )
  const closed = once(child, 'close')
  const events = on(child.stdio[6], 'data')
  const messages = on(child, 'message')
  const output = []

  child.stderr.on('data', (bytes) => output.push(bytes))
  t.after(async () => {
    child.kill()
    await closed
    await events.return()
    await messages.return()
    await native.close()
    await pinned.close()
    await rm(home, { recursive: true, force: true })
  })
  const next = async (iterator) =>
    Promise.race([
      iterator.next().then(({ value }) => value?.[0]),
      closed.then(() => assert.fail(Buffer.concat(output).toString())),
    ])

  child.stdin.end(program)
  if (expectReady) assert.deepEqual(await next(messages), { ready: true })

  return {
    home,
    parent,
    file,
    temporary,
    closed,
    async change(before = null, after = edited) {
      child.send({ parent, change: { before, after } })
      return next(messages)
    },
    async atMove(operation, reply = 'r') {
      assert.equal((await next(events)).toString(), probe ? 's' : 'r')
      await operation()
      child.stdio[7].write(reply)
    },
  }
}

test('the worker refuses when the pinned parent has been moved and replaced', linux, async (t) => {
  const worker = await start(t)
  const moved = path.join(worker.home, 'moved')

  await rename(worker.parent, moved)
  await mkdir(worker.parent)
  assert.deepEqual(await worker.change(), refused)
  assert.deepEqual(await readdir(worker.parent), [])
  assert.deepEqual(await readdir(moved), [])
})

test('the real worker cannot write without Node filesystem write permissions', linux, async (t) => {
  const worker = await start(t, { write: false })

  assert.deepEqual(await worker.change(), refused)
  assert.deepEqual(await readdir(worker.parent), [])
  const deletion = await start(t, { write: false })

  await writeFile(deletion.file, original.text, { mode: original.mode })
  assert.deepEqual(await deletion.change(original, null), refused)
  assert.equal(await readFile(deletion.file, 'utf8'), original.text)
})

for (const [reason, options] of [
  ['Node permission mode', { permission: false }],
  ['addon permission', { allowAddon: false }],
  ['a matching addon hash', { corrupt: true }],
]) {
  test(`the worker does not start without ${reason}`, linux, async (t) => {
    const worker = await start(t, { ...options, expectReady: false })

    assert.deepEqual(await worker.closed, [1, null])
    assert.deepEqual(await readdir(worker.parent), [])
  })
}

for (const kind of ['regular file', 'symlink', 'hardlink', 'directory']) {
  for (const [action, after] of [
    ['replacement', edited],
    ['undo removal', null],
  ]) {
    test(`${action} preserves a concurrent ${kind}`, linux, async (t) => {
      const worker = await start(t, { race: true })
      const outside = path.join(worker.home, 'outside')
      const saved = path.join(worker.parent, 'saved')

      await writeFile(worker.file, original.text, { mode: original.mode })
      await writeFile(outside, 'outside content')
      const result = worker.change(original, after)
      let identity

      await worker.atMove(async () => {
        await rename(worker.file, saved)
        if (kind === 'regular file')
          await writeFile(worker.file, original.text, { mode: original.mode })
        if (kind === 'symlink') await symlink(outside, worker.file)
        if (kind === 'hardlink') await link(outside, worker.file)
        if (kind === 'directory') {
          await mkdir(worker.file)
          await writeFile(path.join(worker.file, 'contained'), 'directory content')
        }
        identity = (await lstat(worker.file)).ino
      })
      await worker.atMove(async () => {})
      assert.deepEqual(await result, refused)
      assert.equal((await lstat(worker.file)).ino, identity)
      assert.equal(await readFile(saved, 'utf8'), original.text)
      assert.equal(await readFile(outside, 'utf8'), 'outside content')
      if (kind === 'regular file') assert.equal(await readFile(worker.file, 'utf8'), original.text)
      if (kind === 'symlink') assert.equal(await readlink(worker.file), outside)
      if (kind === 'hardlink') assert.equal((await stat(outside)).ino, identity)
      if (kind === 'directory')
        assert.equal(
          await readFile(path.join(worker.file, 'contained'), 'utf8'),
          'directory content',
        )
      assert.deepEqual((await readdir(worker.parent)).sort(), ['file', 'saved'])
    })
  }
}

test('NOREPLACE preserves a file created after the last absent check', linux, async (t) => {
  const worker = await start(t, { race: true })
  const result = worker.change()

  await worker.atMove(() => writeFile(worker.file, 'concurrent'))
  assert.deepEqual(await result, refused)
  assert.equal(await readFile(worker.file, 'utf8'), 'concurrent')
  assert.deepEqual(await readdir(worker.parent), ['file'])
})

for (const [label, before, after] of [
  ['stage', null, edited],
  ['undo trash', original, null],
]) {
  test(`a collision with the ${label} leaves both names intact`, linux, async (t) => {
    const worker = await start(t, { race: !!before })

    if (before) await writeFile(worker.file, before.text, { mode: before.mode })
    if (!before) await writeFile(worker.temporary, 'collision')
    const result = worker.change(before, after)

    if (before) await worker.atMove(() => writeFile(worker.temporary, 'collision'))
    assert.deepEqual(await result, refused)
    assert.equal(await readFile(worker.temporary, 'utf8'), 'collision')
    if (before) assert.equal(await readFile(worker.file, 'utf8'), before.text)
    else await assert.rejects(stat(worker.file), { code: 'ENOENT' })
  })
}

test(
  'a collision during undo rollback leaves the displaced entry beside the new file',
  linux,
  async (t) => {
    const worker = await start(t, { race: true })

    await writeFile(worker.file, original.text, { mode: original.mode })
    const saved = path.join(worker.parent, 'saved')
    const result = worker.change(original, null)

    await worker.atMove(async () => {
      await rename(worker.file, saved)
      await writeFile(worker.file, 'displaced')
    })
    await worker.atMove(() => writeFile(worker.file, 'concurrent'))
    assert.deepEqual(await result, unknown)
    assert.equal(await readFile(worker.file, 'utf8'), 'concurrent')
    assert.equal(await readFile(worker.temporary, 'utf8'), 'displaced')
    assert.equal(await readFile(saved, 'utf8'), original.text)
  },
)

test(
  'unsupported RENAME_EXCHANGE is refused without ordinary rename fallback',
  linux,
  async (t) => {
    const worker = await start(t, { race: true })

    await writeFile(worker.file, original.text, { mode: original.mode })
    const result = worker.change(original, edited)

    await worker.atMove(async () => {}, 'e')
    assert.deepEqual(await result, refused)
    assert.equal(await readFile(worker.file, 'utf8'), original.text)
    assert.deepEqual(await readdir(worker.parent), ['file'])
  },
)

test(
  'the loaded helper seals executable mappings before processing a mutation',
  linux,
  async (t) => {
    const worker = await start(t, { race: true, probe: true })
    const result = worker.change()

    await worker.atMove(async () => {})
    assert.deepEqual(await result, { ok: true, value: null })
  },
)

test(
  'a bind-mounted target on the same device is refused',
  { ...linux, skip: !supported || !mountTests },
  async (t) => {
    const worker = await start(t)
    const outside = path.join(worker.home, 'outside')

    await writeFile(worker.file, original.text, { mode: original.mode })
    await writeFile(outside, original.text, { mode: original.mode })
    execFileSync('/usr/bin/mount', ['--bind', outside, worker.file])
    try {
      assert.equal((await stat(worker.file)).dev, (await stat(worker.parent)).dev)
      assert.deepEqual(await worker.change(original, edited), refused)
      assert.equal(await readFile(outside, 'utf8'), original.text)
    } finally {
      execFileSync('/usr/bin/umount', [worker.file])
    }
  },
)
