// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rename, rm, symlink } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { branchSlug, folderIdentity, relativeFolder, safeFolder } from './paths.ts'

test('limits branch names and resolves cross-platform relative paths', () => {
  assert.equal(branchSlug('Fix_15-fast'), 'fix_15-fast')
  for (const value of [
    '',
    '-flag',
    'a/b',
    'a\\b',
    'a b',
    'a..b',
    'refs@{0}',
    'a.lock',
    'C:a',
    'a\n',
    'é',
    'a'.repeat(49),
  ])
    assert.throws(() => branchSlug(value))
  for (const value of [
    '/tmp',
    '\\\\server\\path',
    'C:folder',
    'C:\\folder',
    '../repo',
    'a\\..\\b',
    'a\0b',
  ])
    assert.throws(() => relativeFolder(value))
  assert.equal(relativeFolder('./apps\\desktop'), 'apps/desktop')
  assert.equal(relativeFolder(''), '.')
})

test('rejects intermediate symlinks and distinguishes a replaced authorized folder', async (t) => {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-paths-')))

  t.after(() => rm(temp, { recursive: true, force: true }))
  const root = path.join(temp, 'root')

  await mkdir(path.join(root, 'apps'), { recursive: true })
  await symlink(temp, path.join(root, 'link'), 'junction')
  assert.equal(await safeFolder(root, 'apps'), path.join(root, 'apps'))
  await assert.rejects(safeFolder(root, 'link/root/apps'))
  const identity = await folderIdentity(root)

  await rename(root, path.join(temp, 'old'))
  await mkdir(root)
  assert.notEqual((await folderIdentity(root)).identity, identity.identity)
})
