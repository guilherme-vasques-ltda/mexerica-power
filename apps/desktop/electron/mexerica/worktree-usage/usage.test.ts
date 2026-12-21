// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { managedWorktreePath } from '../../project-workspaces/paths.ts'

import { UsageMeter, defaultLimits } from './usage.ts'

import type { TestContext } from 'node:test'
import type { StoredWorktree } from '../../project-workspaces/registry.ts'

const never = () => false
const repositoryId = 'a'.repeat(64)

async function scratch(t: TestContext) {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-usage-')))

  t.after(async () => {
    await chmod(directory, 0o700).catch(() => {})
    await rm(directory, { recursive: true, force: true })
  })

  return directory
}

async function copy(directory: string, state: StoredWorktree['state'] = 'ready') {
  const id = randomUUID()
  const root = managedWorktreePath(directory, repositoryId, id)

  await mkdir(root, { recursive: true })

  return {
    root,
    record: { id, repositoryId, worktreeRoot: root, state, identity: null } as StoredWorktree,
  }
}

const bytes = (size: number) => Buffer.alloc(size, 1)

test('sums nested files, including a real node_modules folder', async (t) => {
  const directory = await scratch(t)
  const { root, record } = await copy(directory)

  await mkdir(path.join(root, 'src', 'deep'), { recursive: true })
  await mkdir(path.join(root, 'node_modules', 'pkg'), { recursive: true })
  await writeFile(path.join(root, 'a.txt'), bytes(100))
  await writeFile(path.join(root, 'src', 'deep', 'b.txt'), bytes(200))
  await writeFile(path.join(root, 'node_modules', 'pkg', 'c.js'), bytes(400))
  assert.equal(await new UsageMeter().folder(directory, record, never), 700)
})

test('does not follow symlinks inside or outside the folder', async (t) => {
  const directory = await scratch(t)
  const outside = await scratch(t)
  const { root, record } = await copy(directory)

  await writeFile(path.join(outside, 'huge.bin'), bytes(100_000))
  await writeFile(path.join(root, 'a.txt'), bytes(10))
  await symlink(outside, path.join(root, 'external'))
  await symlink(path.join(root, 'a.txt'), path.join(root, 'internal'))
  const total = await new UsageMeter().folder(directory, record, never)

  assert.ok(total !== null && total >= 10 && total < 1000)
})

test('a missing folder is unavailable, never zero', async (t) => {
  const directory = await scratch(t)
  const { root, record } = await copy(directory)

  await rm(root, { recursive: true })
  assert.equal(await new UsageMeter().folder(directory, record, never), null)
})

test('only ready copies are measured', async (t) => {
  const directory = await scratch(t)

  for (const state of ['missing', 'closed', 'creating'] as const) {
    const { record } = await copy(directory, state)

    assert.equal(await new UsageMeter().folder(directory, record, never), null)
  }
})

test('a folder the app cannot read is unavailable', async (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores permissions')
  const directory = await scratch(t)
  const { root, record } = await copy(directory)

  await mkdir(path.join(root, 'locked'))
  await writeFile(path.join(root, 'locked', 'x'), bytes(5))
  await chmod(path.join(root, 'locked'), 0o000)
  try {
    assert.equal(await new UsageMeter().folder(directory, record, never), null)
  } finally {
    await chmod(path.join(root, 'locked'), 0o700)
  }
})

test('time limit, entry limit and cancellation all give null', async (t) => {
  const directory = await scratch(t)
  const { root, record } = await copy(directory)

  for (const name of ['1', '2', '3']) await writeFile(path.join(root, name), bytes(1))
  assert.equal(await new UsageMeter(defaultLimits).folder(directory, record, never), 3)
  assert.equal(
    await new UsageMeter({ ...defaultLimits, maxMs: -1 }).folder(directory, record, never),
    null,
  )
  assert.equal(
    await new UsageMeter({ ...defaultLimits, maxEntries: 2 }).folder(directory, record, never),
    null,
  )
  assert.equal(await new UsageMeter().folder(directory, record, () => true), null)
})

test('a folder replaced during the measurement is unavailable', async (t) => {
  const directory = await scratch(t)
  const { root, record } = await copy(directory)
  let calls = 0
  let swapped = false

  await writeFile(path.join(root, 'a.txt'), bytes(10))
  const stopped = () => {
    calls += 1
    if (calls === 2) {
      swapped = true
      renameSync(root, `${root}-old`)
      mkdirSync(root)
      writeFileSync(path.join(root, 'a.txt'), bytes(10))
    }

    return false
  }

  assert.equal(await new UsageMeter().folder(directory, record, stopped), null)
  assert.equal(swapped, true)
})

test('a folder that is not the one registered is unavailable', async (t) => {
  const directory = await scratch(t)
  const { record } = await copy(directory)

  assert.equal(
    await new UsageMeter().folder(directory, { ...record, identity: 'f'.repeat(64) }, never),
    null,
  )
})

test('a set is the sum of its members and null when one is unavailable', async (t) => {
  const directory = await scratch(t)
  const one = await copy(directory)
  const two = await copy(directory)
  const gone = await copy(directory)

  await writeFile(path.join(one.root, 'a'), bytes(10))
  await writeFile(path.join(two.root, 'a'), bytes(20))
  await rm(gone.root, { recursive: true })
  const meter = new UsageMeter()

  assert.equal(await meter.members(directory, [one.record, two.record], never), 30)
  assert.equal(await meter.members(directory, [one.record, gone.record], never), null)
  assert.equal(await meter.members(directory, [], never), null)
})

test('a short cache returns the same value until the folder identity changes', async (t) => {
  const directory = await scratch(t)
  const { root, record } = await copy(directory)
  const meter = new UsageMeter()

  await writeFile(path.join(root, 'a'), bytes(10))
  assert.equal(await meter.folder(directory, record, never), 10)
  await writeFile(path.join(root, 'b'), bytes(10))
  assert.equal(await meter.folder(directory, record, never), 10)
  assert.equal(await new UsageMeter().folder(directory, record, never), 20)
})

test('a subfolder swapped for a link or another folder during the measurement is unavailable', async (t) => {
  for (const swap of ['link', 'folder'] as const) {
    const directory = await scratch(t)
    const outside = await scratch(t)
    const { root, record } = await copy(directory)
    const sub = path.join(root, 'sub')

    await mkdir(sub)
    await writeFile(path.join(sub, 'a.txt'), bytes(10))
    await writeFile(path.join(outside, 'big.bin'), bytes(5000))
    let swapped = false
    const meter = new UsageMeter(defaultLimits, {
      beforeOpen: (opening) => {
        if (opening !== sub || swapped) return
        swapped = true
        renameSync(sub, `${sub}-old`)
        if (swap === 'link') symlinkSync(outside, sub)
        else mkdirSync(sub)
      },
    })

    assert.equal(await meter.folder(directory, record, never), null, swap)
    assert.equal(swapped, true)
  }
})

test('a subfolder replaced while it is being read is unavailable', async (t) => {
  const directory = await scratch(t)
  const { root, record } = await copy(directory)
  const sub = path.join(root, 'sub')

  await mkdir(sub)
  await writeFile(path.join(sub, 'a.txt'), bytes(10))
  let calls = 0
  const stopped = () => {
    calls += 1
    if (calls === 3) {
      renameSync(sub, `${sub}-old`)
      mkdirSync(sub)
    }

    return false
  }

  assert.equal(await new UsageMeter().folder(directory, record, stopped), null)
})

test('nothing outside the folder is listed or counted when a subfolder becomes a link', async (t) => {
  const directory = await scratch(t)
  const outside = await scratch(t)
  const { root, record } = await copy(directory)
  const sub = path.join(root, 'sub')

  await mkdir(sub)
  await writeFile(path.join(sub, 'inside.txt'), bytes(10))
  await writeFile(path.join(outside, 'outside-secret.bin'), bytes(5000))
  let swapped = false
  const stopped = () => false
  const meter = new UsageMeter(defaultLimits, {
    beforeOpen: (opening) => {
      if (opening !== sub || swapped) return
      swapped = true
      renameSync(sub, `${sub}-old`)
      symlinkSync(outside, sub)
    },
  })
  const original = stopped

  assert.equal(await meter.folder(directory, record, original), null)
  assert.equal(swapped, true)
})

test('a folder opened through its handle is the one measured even if its path is swapped after opening', async (t) => {
  if (process.platform !== 'linux' && process.platform !== 'darwin')
    return t.skip('no handle access')
  const directory = await scratch(t)
  const outside = await scratch(t)
  const { root, record } = await copy(directory)
  const sub = path.join(root, 'sub')

  await mkdir(sub)
  await writeFile(path.join(sub, 'inside.txt'), bytes(10))
  await writeFile(path.join(outside, 'outside.bin'), bytes(5000))
  let calls = 0
  const stopped = () => {
    calls += 1
    if (calls === 3) {
      renameSync(sub, `${sub}-old`)
      symlinkSync(outside, sub)
    }

    return false
  }
  const total = await new UsageMeter().folder(directory, record, stopped)

  assert.ok(total === null || total < 1000, String(total))
})
