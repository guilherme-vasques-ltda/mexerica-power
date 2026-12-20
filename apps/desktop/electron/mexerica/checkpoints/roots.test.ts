import assert from 'node:assert/strict'
import { mkdirSync, renameSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { folderIdentity } from '../../project-workspaces/paths.ts'

import { acceptFolder } from './roots.ts'
import { sandbox } from './test-helpers.ts'

import type { RootsContext } from './roots.ts'

async function context(box: ReturnType<typeof sandbox>, picked: string[]): Promise<RootsContext> {
  const allowed = await Promise.all(picked.map((dir) => folderIdentity(dir)))

  return {
    userData: path.join(box.dir, 'data'),
    ownerDir: path.join(box.base, 'c'.repeat(32)),
    ownerRef: 'owner-1',
    home: path.join(box.dir, 'home'),
    allowed: () => Promise.resolve(allowed),
  }
}

test('a picked folder is accepted, with a vault per account and folder', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const ctx = await context(box, [box.root])
  const folder = await acceptFolder(box.root, ctx)

  assert.equal(typeof folder, 'object')
  assert.ok(typeof folder === 'object' && folder.vault.startsWith(ctx.ownerDir))
  const other = await acceptFolder(box.root, { ...ctx, ownerRef: 'owner-2' })

  assert.ok(typeof other === 'object' && typeof folder === 'object' && other.vault !== folder.vault)
})

test('a path the server names that was never picked here is refused', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const elsewhere = path.join(box.dir, 'elsewhere')

  mkdirSync(elsewhere)
  assert.equal(await acceptFolder(elsewhere, await context(box, [box.root])), 'unknown')
})

test('a picked folder replaced by another at the same path is refused', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const ctx = await context(box, [box.root])

  renameSync(box.root, `${box.root}-old`)
  mkdirSync(box.root)
  assert.equal(await acceptFolder(box.root, ctx), 'unknown')
})

test('bad, missing, broad, system and app-data paths are refused', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const home = path.join(box.dir, 'home')

  mkdirSync(home)
  mkdirSync(path.join(box.dir, 'data'), { recursive: true })
  const ctx = await context(box, [box.root, home, path.join(box.dir, 'data')])

  assert.equal(await acceptFolder('relative/dir', ctx), 'invalid')
  assert.equal(await acceptFolder(`${box.root}/../project`, ctx), 'invalid')
  assert.equal(await acceptFolder(`${box.root}\u0007`, ctx), 'invalid')
  assert.equal(await acceptFolder(path.join(box.dir, 'nope'), ctx), 'missing')
  assert.equal(await acceptFolder(home, ctx), 'broad')
  assert.equal(await acceptFolder(path.parse(box.root).root, ctx), 'broad')
  if (process.platform !== 'win32') assert.equal(await acceptFolder('/etc', ctx), 'system')
  assert.equal(await acceptFolder(path.join(box.dir, 'data'), ctx), 'app_data')
  assert.equal(await acceptFolder(box.dir, await context(box, [box.dir])), 'app_data')
})

test('a link to a picked folder is not taken in its place', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const link = path.join(box.dir, 'link')

  symlinkSync(box.root, link)
  assert.equal(await acceptFolder(link, await context(box, [box.root])), 'invalid')
})
