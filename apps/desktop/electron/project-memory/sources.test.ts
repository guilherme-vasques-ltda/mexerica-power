// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { scanProjectSources } from './sources.ts'

import type { TestContext } from 'node:test'

async function project(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'memory-')))
  const root = path.join(temp, 'project')

  t.after(() => rm(temp, { recursive: true, force: true }))
  await mkdir(root)

  return root
}

async function put(root: string, file: string, text = file) {
  const target = path.join(root, file)

  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, text)
}

function git(root: string, ...args: string[]) {
  const executable = process.platform === 'win32' ? 'git.exe' : 'git'

  return execFileSync(
    executable,
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      '-c',
      'commit.gpgsign=false',
      '-C',
      root,
      ...args,
    ],
    { encoding: 'utf8' },
  ).trim()
}

test('plain folder includes root instructions and nested docs only, with stable content hashes', async (t) => {
  const root = await project(t)

  for (const file of [
    'README.md',
    'AGENTS.md',
    'CLAUDE.md',
    'docs/adr/decisão.md',
    'docs/README.md',
    'docs/icon.png',
    'docs/example/AGENTS.md',
    'docs/CLAUDE.md',
    'lib/README.md',
    'lib/CLAUDE.md',
    'docs/node_modules/pkg/README.md',
    'docs/nested/.git',
    'docs/nested/private.md',
    '.gitignore',
    '.env',
    'docs/.env.md',
    'docs/.private/data.md',
  ])
    await put(root, file)

  const snapshot = await scanProjectSources(root)

  assert.deepEqual(
    snapshot.sources.map((s) => s.path),
    ['AGENTS.md', 'CLAUDE.md', 'README.md', 'docs/adr/decisão.md', 'docs/README.md'],
  )
  assert.equal(snapshot.head, null)
  assert.equal(snapshot.branch, null)
  assert.equal(snapshot.truncated, false)
  assert.equal(snapshot.sources[0].hash, createHash('sha256').update('AGENTS.md').digest('hex'))
  assert.match(snapshot.repositoryId, /^[0-9a-f]{64}$/)
  assert.equal(JSON.stringify(snapshot).includes(root), false)
  const nested = await scanProjectSources(path.join(root, 'lib'))

  assert.deepEqual(
    nested.sources.map((s) => s.path),
    ['CLAUDE.md', 'README.md'],
  )
  assert.notEqual(snapshot.repositoryId, nested.repositoryId)
})

test('linked worktrees share project identity while reading only their own tracked, current files', async (t) => {
  const root = await project(t)
  const other = path.resolve(root, '../worktree')

  git(root, 'init', '-q', '-b', 'main')
  await put(root, 'README.md', 'initial')
  await put(root, 'docs/decision.md')
  await put(root, 'docs/ignored.md')
  await put(root, 'nested/AGENTS.md')
  git(root, 'add', 'README.md', 'docs/decision.md', 'nested/AGENTS.md')
  git(root, 'commit', '-qm', 'start')
  git(root, 'worktree', 'add', '-q', '-b', 'other', other)
  const original = await scanProjectSources(root)

  assert.equal(original.head, git(root, 'rev-parse', 'HEAD'))
  assert.equal(original.branch, 'main')
  assert.deepEqual(
    original.sources.map((s) => s.path),
    ['README.md', 'docs/decision.md'],
  )
  assert.equal(original.sources[0].committed, true)
  await put(other, 'README.md', 'draft')
  await rm(path.join(other, 'docs/decision.md'))
  const draft = await scanProjectSources(other)

  assert.equal(draft.repositoryId, original.repositoryId)
  assert.equal(draft.branch, 'other')
  assert.equal(draft.sources.length, 1)
  assert.equal(draft.sources[0].text, 'draft')
  assert.equal(draft.sources[0].committed, false)
  git(other, 'add', 'README.md')
  assert.equal((await scanProjectSources(other)).sources[0].committed, false)
  assert.notEqual(draft.sources[0].hash, original.sources[0].hash)
  assert.deepEqual(await scanProjectSources(root), original)
  const nested = await scanProjectSources(path.join(other, 'nested'))

  assert.notEqual(nested.repositoryId, original.repositoryId)
  assert.deepEqual(
    nested.sources.map((s) => s.path),
    ['AGENTS.md'],
  )
  assert.equal(
    nested.repositoryId,
    (await scanProjectSources(path.join(root, 'nested'))).repositoryId,
  )
  git(other, 'checkout', '-q', '--detach')
  assert.equal((await scanProjectSources(other)).branch, null)
})

test('a new repository scans only staged paths, without invoking Git fsmonitor or content filters', async (t) => {
  const root = await project(t)
  const marker = path.join(root, 'invoked')

  git(root, 'init', '-q', '-b', 'main')
  await put(root, 'README.md')
  await put(root, 'CLAUDE.md')
  git(root, 'add', 'README.md')
  await put(root, '.gitattributes', '*.md filter=verify')
  git(root, 'config', 'filter.verify.clean', 'echo check > invoked')
  git(root, 'config', 'core.fsmonitor', 'echo check > invoked')
  const snapshot = await scanProjectSources(root)

  assert.equal(snapshot.head, null)
  assert.equal(snapshot.sources[0].committed, false)
  assert.equal(snapshot.branch, 'main')
  assert.deepEqual(
    snapshot.sources.map((s) => s.path),
    ['README.md'],
  )
  await assert.rejects(readFile(marker), { code: 'ENOENT' })
})

test('invalid roots, broken Git metadata and forged linked worktrees fail closed', async (t) => {
  const root = await project(t)

  await assert.rejects(scanProjectSources('relative'))
  await put(root, 'README.md')
  await assert.rejects(scanProjectSources(path.join(root, 'README.md')))
  await put(root, '.git', 'invalid')
  await assert.rejects(scanProjectSources(root))
  const other = path.resolve(root, '../other')

  await mkdir(other)
  git(other, 'init', '-q', '-b', 'main')
  await put(root, '.git', `gitdir: ${path.join(other, '.git')}\n`)
  await assert.rejects(scanProjectSources(root))
})

test(
  'links and replaced intermediate directories do not supply content',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = await project(t)
    const outside = path.resolve(root, '../outside')

    await put(outside, 'outside.md')
    await symlink(path.join(outside, 'outside.md'), path.join(root, 'README.md'))
    await link(path.join(outside, 'outside.md'), path.join(root, 'CLAUDE.md'))
    await symlink(outside, path.join(root, 'docs'))
    assert.deepEqual((await scanProjectSources(root)).sources, [])
    await assert.rejects(scanProjectSources(path.join(root, 'docs')))
    await rm(path.join(root, 'docs'))
    git(root, 'init', '-q', '-b', 'main')
    await put(root, 'docs/outside.md')
    await put(root, 'AGENTS.md')
    git(root, 'add', '.')
    await rm(path.join(root, 'docs'), { recursive: true })
    await symlink(outside, path.join(root, 'docs'))
    await rm(path.join(root, 'AGENTS.md'))
    await symlink(path.join(outside, 'outside.md'), path.join(root, 'AGENTS.md'))
    assert.deepEqual((await scanProjectSources(root)).sources, [])
  },
)

test('sensitive filenames, common secret patterns, binary data and invisible controls are omitted', async (t) => {
  const root = await project(t)
  const unsafe = [
    [`ghp_${'1'.repeat(36)}.md`, 'omit'],
    ['credentials.md', 'do not include'],
    ['a.md', 'API_KEY=example-credential'],
    ['b.md', '-----BEGIN PRIVATE KEY-----'],
    ['c.md', `key ghp_${'1'.repeat(36)}`],
    ['d.md', 'prefix\0suffix'],
    ['e.md', 'prefix\u202esuffix'],
    ['f.md', `Bearer ${'q'.repeat(20)}`],
  ]

  for (const [file, text] of unsafe) await put(root, `docs/${file}`, text)
  await put(root, 'docs/ok.md', '# Public\n\nDocumentação')
  const snapshot = await scanProjectSources(root)

  assert.equal(snapshot.truncated, true)
  assert.deepEqual(
    snapshot.sources.map((s) => s.path),
    ['docs/ok.md'],
  )
})

test('scan limits apply to individual files, total bytes, depth and document count', async (t) => {
  const root = await project(t)

  await put(root, 'README.md', 'a'.repeat(129 * 1024))
  await put(root, 'AGENTS.md', 'safe')
  await put(root, 'docs/1/2/3/4/5/6/7/8/deep.md')
  const initial = await scanProjectSources(root)

  assert.equal(initial.truncated, true)
  assert.deepEqual(
    initial.sources.map((s) => s.path),
    ['AGENTS.md'],
  )
  for (let i = 0; i < 20; i++) await put(root, `docs/file-${i}.md`, 'x'.repeat(128 * 1024))
  const total = await scanProjectSources(root)

  assert.equal(total.truncated, true)
  assert.equal(total.sources.length, 16)
  await rm(path.join(root, 'docs'), { recursive: true })
  await rm(path.join(root, 'README.md'))
  for (let i = 0; i < 130; i++) await put(root, `docs/${i}.md`)
  const many = await scanProjectSources(root)

  assert.equal(many.truncated, true)
  assert.equal(many.sources.length, 128)
  assert.equal(many.sources[0].text, 'safe')
})

test('the package projection only includes names, never scripts, credentials or URLs', async (t) => {
  const root = await project(t)
  const pkg = {
    name: '@team/project',
    scripts: { postinstall: 'do not run this' },
    custom: 'omit',
    dependencies: { react: 'https://example.test/ignore', 'https://example.test': 'unsafe' },
    devDependencies: { typescript: '^5.0.0' },
  }

  git(root, 'init', '-q', '-b', 'main')
  await put(root, 'package.json', JSON.stringify(pkg))
  assert.deepEqual((await scanProjectSources(root)).sources, [])
  git(root, 'add', 'package.json')
  git(root, 'commit', '-qm', 'manifest')
  const snapshot = await scanProjectSources(root)

  assert.equal(snapshot.sources.length, 1)
  assert.equal(snapshot.sources[0].path, 'package.json')
  assert.equal(
    snapshot.sources[0].text,
    'Package: @team/project\nLanguage: TypeScript\nFrameworks: react\nDependencies: react, typescript',
  )
  assert.equal(snapshot.sources[0].committed, true)
  await put(root, 'package.json', JSON.stringify({ ...pkg, custom: 'another' }))
  const changed = await scanProjectSources(root)

  assert.equal(changed.sources[0].committed, false)
  assert.equal(snapshot.sources[0].hash, changed.sources[0].hash)
})
