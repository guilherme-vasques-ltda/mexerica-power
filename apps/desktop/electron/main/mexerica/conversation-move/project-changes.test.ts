// MEP-3035: project manifests name only bounded, safe changes from the authorized folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { projectChangesManifest } from './project-changes.ts'

async function repository(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'project-move-'))
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' })

  try {
    git('init', '-q')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.invalid')
    await writeFile(path.join(root, 'keep.txt'), 'base')
    git('add', '.')
    git('commit', '-qm', 'base')
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('manifests added, edited and deleted files from the linked project folder only', () =>
  repository(async (root) => {
    await writeFile(path.join(root, 'keep.txt'), 'updated')
    await writeFile(path.join(root, 'new.txt'), 'new content')
    await rm(path.join(root, 'keep.txt'))
    await writeFile(path.join(root, 'changed.txt'), 'tracked')
    execFileSync('git', ['-C', root, 'add', 'changed.txt'])
    execFileSync('git', ['-C', root, 'commit', '-qm', 'tracked'])
    await writeFile(path.join(root, 'changed.txt'), 'changed')
    await writeFile(path.join(root, '.env'), 'secret')

    const manifest = await projectChangesManifest(root)
    const byPath = new Map(manifest.files.map((file) => [file.path, file]))

    assert.deepEqual(byPath.get('keep.txt'), { path: 'keep.txt', status: 'deleted', size: 0 })
    assert.equal(byPath.get('new.txt')?.status, 'added')
    assert.equal(byPath.get('changed.txt')?.status, 'modified')
    assert.equal(byPath.has('.env'), false)
    assert.equal(manifest.skipped, 1)
  }))

test('a destination-like second folder remains untouched by preview', () =>
  repository(async (source) => {
    const destination = await mkdtemp(path.join(tmpdir(), 'project-destination-'))
    try {
      await writeFile(path.join(source, 'new.txt'), 'source')
      await writeFile(path.join(destination, 'new.txt'), 'destination')
      const manifest = await projectChangesManifest(source)

      assert.equal(manifest.files.some((file) => file.path === 'new.txt'), true)
      assert.equal(await readFile(path.join(destination, 'new.txt'), 'utf8'), 'destination')
    } finally {
      await rm(destination, { recursive: true, force: true })
    }
  }))
