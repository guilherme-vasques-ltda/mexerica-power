// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rename, rm, symlink } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  branchSlug,
  expectedRoot,
  folderIdentity,
  managedWorktreePath,
  relativeFolder,
  safeFolder,
} from './paths.ts'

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

test('keeps a copy on Windows within the path Git accepts, and an earlier copy where it was', () => {
  const directory = path.join(path.sep, 'scope')
  const repositoryId = 'a'.repeat(64)
  const id = '3bf3ab9c-29ce-4480-a869-a77c8d6b19ce'
  // C:\Users\<20 characters>\AppData\Roaming\Mexerica\project-workspaces\<64 characters>
  const scope = 138
  const short = managedWorktreePath(directory, repositoryId, id, 'win32')

  assert.ok(scope + short.length - directory.length < 220 - 40)
  const earlier = path.join(directory, 'worktrees', repositoryId, id)

  assert.equal(expectedRoot(directory, { id, repositoryId, worktreeRoot: earlier }), earlier)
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
