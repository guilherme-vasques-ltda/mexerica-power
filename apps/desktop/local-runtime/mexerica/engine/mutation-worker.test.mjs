import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const linux = { skip: process.platform !== 'linux', timeout: 10_000 }
const worker = await readFile(new URL('./mutation-worker.mjs', import.meta.url))

async function start(t, { write = true, permission = true } = {}) {
  const home = await mkdtemp(path.join(await realpath(tmpdir()), 'mutation-worker-'))
  const parent = path.join(home, 'selected')
  await mkdir(parent)
  const pinned = await open(parent)
  const child = spawn(
    process.execPath,
    [
      ...(permission
        ? [
            '--permission',
            '--allow-fs-read=/proc/self/fd',
            '--allow-fs-read=/proc/self/fdinfo',
            ...(write
              ? ['--allow-fs-write=/proc/self/fd/4/file', '--allow-fs-write=/proc/self/fd/4/temp']
              : []),
          ]
        : []),
      '--input-type=module',
      '-',
    ],
    { env: {}, stdio: ['pipe', 'ignore', 'ignore', 'ipc', pinned.fd] },
  )
  const closed = once(child, 'close')

  t.after(async () => {
    child.kill()
    await closed
    await pinned.close()
    await rm(home, { recursive: true, force: true })
  })
  child.stdin.end(worker)
  if (permission) {
    const [message] = await once(child, 'message')
    assert.deepEqual(message, { ready: true })
  }

  return {
    home,
    parent,
    closed,
    async write() {
      child.send({
        parent,
        name: 'file',
        temporary: 'temp',
        change: { before: null, after: { text: 'new', mode: 0o600 } },
      })
      const [message] = await once(child, 'message')
      return message
    },
  }
}

test('the worker refuses when the pinned parent has been moved and replaced', linux, async (t) => {
  const worker = await start(t)
  const moved = path.join(worker.home, 'moved')
  await rename(worker.parent, moved)
  await mkdir(worker.parent)

  assert.deepEqual(await worker.write(), { ok: false })
  assert.deepEqual(await readdir(worker.parent), [])
  assert.deepEqual(await readdir(moved), [])
})

test('the real worker cannot write without Node filesystem write permissions', linux, async (t) => {
  const worker = await start(t, { write: false })

  assert.deepEqual(await worker.write(), { ok: false })
  assert.deepEqual(await readdir(worker.parent), [])
})

test('the worker does not start without Node permission mode', linux, async (t) => {
  const worker = await start(t, { permission: false })

  assert.deepEqual(await worker.closed, [1, null])
})
