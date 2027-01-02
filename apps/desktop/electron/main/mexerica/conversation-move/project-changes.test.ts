// MEP-3035: project manifests name only bounded, safe changes from the authorized folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { projectChangesManifest, uploadProjectChange } from './project-changes.ts'

const git = process.platform === 'win32' ? 'C:\\Program Files\\Git\\cmd\\git.exe' : '/usr/bin/git'

async function repository(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'project-move-'))
  const runGit = (...args: string[]) =>
    execFileSync(git, ['-C', root, ...args], { stdio: 'ignore' })

  try {
    runGit('init', '-q')
    runGit('config', 'user.name', 'Test')
    runGit('config', 'user.email', 'test@example.invalid')
    await writeFile(path.join(root, 'keep.txt'), 'base')
    runGit('add', '.')
    runGit('commit', '-qm', 'base')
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
    execFileSync(git, ['-C', root, 'add', 'changed.txt'])
    execFileSync(git, ['-C', root, 'commit', '-qm', 'tracked'])
    await writeFile(path.join(root, 'changed.txt'), 'changed')
    await writeFile(path.join(root, '.env'), 'secret')
    await writeFile(path.join(root, 'credentials.json'), '{}')
    await writeFile(path.join(root, 'private.pem'), 'private')

    const manifest = await projectChangesManifest(root)
    const byPath = new Map(manifest.files.map((file) => [file.path, file]))

    assert.deepEqual(byPath.get('keep.txt'), { path: 'keep.txt', status: 'deleted', size: 0 })
    assert.equal(byPath.get('new.txt')?.status, 'added')
    assert.equal(byPath.get('changed.txt')?.status, 'modified')
    assert.equal(byPath.has('.env'), false)
    assert.equal(byPath.has('credentials.json'), false)
    assert.equal(byPath.has('private.pem'), false)
    assert.equal(manifest.skipped, 3)
  }))

test('a destination-like second folder remains untouched by preview', () =>
  repository(async (source) => {
    const destination = await mkdtemp(path.join(tmpdir(), 'project-destination-'))

    try {
      await writeFile(path.join(source, 'new.txt'), 'source')
      await writeFile(path.join(destination, 'new.txt'), 'destination')
      const manifest = await projectChangesManifest(source)

      assert.equal(
        manifest.files.some((file) => file.path === 'new.txt'),
        true,
      )
      assert.equal(await readFile(path.join(destination, 'new.txt'), 'utf8'), 'destination')
    } finally {
      await rm(destination, { recursive: true, force: true })
    }
  }))

test('uploads a selected source file by hash without touching a destination copy', () =>
  repository(async (source) => {
    const destination = await mkdtemp(path.join(tmpdir(), 'project-package-'))

    await writeFile(path.join(source, 'new.txt'), 'source payload')
    await writeFile(path.join(destination, 'new.txt'), 'destination payload')
    const manifest = await projectChangesManifest(source)
    const file = manifest.files.find((entry) => entry.path === 'new.txt')!
    let uploaded = Buffer.alloc(0)
    const server = createServer((request, response) => {
      const chunks: Buffer[] = []

      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        uploaded = Buffer.concat(chunks)
        response.writeHead(200).end()
      })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()

      assert.ok(address && typeof address === 'object')
      await uploadProjectChange({
        folder: source,
        path: file.path,
        size: file.size,
        sha256: file.sha256!,
        url: `http://127.0.0.1:${address.port}/upload`,
      })
      assert.equal(uploaded.toString(), 'source payload')
      assert.equal(await readFile(path.join(destination, 'new.txt'), 'utf8'), 'destination payload')
    } finally {
      server.close()
      await rm(destination, { recursive: true, force: true })
    }
  }))

test('omits credentials, external links and oversized files without hiding safe edits', () =>
  repository(async (root) => {
    await writeFile(path.join(root, 'settings.txt'), 'api_key=' + 'example'.repeat(5))
    await writeFile(path.join(root, 'big.txt'), '')
    await truncate(path.join(root, 'big.txt'), 26 * 1024 * 1024)
    if (process.platform !== 'win32') await symlink('/outside', path.join(root, 'outside'))
    await writeFile(path.join(root, 'keep.txt'), 'safe')
    const result = await projectChangesManifest(root)

    assert.equal(result.skipped, process.platform === 'win32' ? 2 : 3)
    assert.deepEqual(
      result.files.map((file) => file.path),
      ['keep.txt'],
    )
  }))

test('a file ignored after preview cannot be uploaded', () =>
  repository(async (root) => {
    await writeFile(path.join(root, 'new.txt'), 'new file')
    const [file] = (await projectChangesManifest(root)).files

    await writeFile(path.join(root, '.gitignore'), 'new.txt\n')
    await assert.rejects(
      uploadProjectChange({
        folder: root,
        path: file.path,
        size: file.size,
        sha256: file.sha256!,
        url: 'invalid',
      }),
      /no longer included/,
    )
  }))
