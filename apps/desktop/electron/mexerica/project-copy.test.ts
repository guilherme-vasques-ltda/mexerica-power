/* eslint-disable sonarjs/no-os-command-from-path -- the test builds its repository with the git on PATH */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { dropCopies, refreshCopy } from './project-copy-core.ts'

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'mexerica-project-copy-')))

after(() => rmSync(scratch, { recursive: true, force: true }))

const key = { owner: 'a'.repeat(32), teamId: 'team', projectId: 'project' }
const data = path.join(scratch, 'data')
const copy = path.join(data, 'mexerica-project-copies', key.owner, 'team', 'project')
const listed = (folder: string) => (readdirSync(folder, { recursive: true }) as string[]).sort()

test('the copy holds only what git tracks, as plain files, and leaves the folder alone', async () => {
  const source = path.join(scratch, 'shop')
  const git = (...args: string[]) =>
    execFileSync('git', [
      '-C',
      source,
      '-c',
      'user.email=t@example.com',
      '-c',
      'user.name=t',
      // Left on, git writes in the folder after the commit returned.
      '-c',
      'maintenance.auto=false',
      ...args,
    ])
  const put = (name: string, text: string) => {
    mkdirSync(path.dirname(path.join(source, name)), { recursive: true })
    writeFileSync(path.join(source, name), text)
  }

  mkdirSync(data, { recursive: true })
  mkdirSync(source)
  git('init', '-q')
  put('src/app.js', 'committed\n')
  put('.env', 'KEY=1\n')
  put('.claude/settings.json', '{}\n')
  put('.mcp.json', '{}\n')
  symlinkSync(path.join(scratch, 'outside.txt'), path.join(source, 'shortcut.txt'))
  git('add', '-f', '-A')
  git('commit', '-qm', 'one')
  // Neither of these was committed.
  put('local.txt', 'mine\n')
  put('src/app.js', 'edited\n')
  const before = listed(source)

  await refreshCopy(data, key, [{ name: 'shop', path: source }])
  assert.deepEqual(listed(copy), ['.mexerica-heads.json', 'shop', 'shop/src', 'shop/src/app.js'])
  assert.deepEqual(listed(source), before)
  git('commit', '-qam', 'two')
  await refreshCopy(data, key, [{ name: 'shop', path: source }])
  assert.equal(readFileSync(path.join(copy, 'shop/src/app.js'), 'utf8'), 'edited\n')
  await refreshCopy(data, key, [])
  assert.throws(() => readdirSync(copy))
})

test('a refresh that fails leaves no copy behind, not even the one before', async () => {
  const repo = (folder: string) => {
    const source = path.join(scratch, folder)
    const git = (...args: string[]) =>
      execFileSync('git', [
        '-C',
        source,
        '-c',
        'user.email=t@example.com',
        '-c',
        'user.name=t',
        '-c',
        'maintenance.auto=false',
        ...args,
      ])

    mkdirSync(source, { recursive: true })
    git('init', '-q')
    writeFileSync(path.join(source, 'a.txt'), folder)
    git('add', '-A')
    git('commit', '-qm', 'one')

    return source
  }
  const first = repo('one/shop')
  const other = repo('two/shop')

  mkdirSync(data, { recursive: true })
  await refreshCopy(data, key, [{ name: 'shop', path: first }])
  assert.equal(readFileSync(path.join(copy, 'shop/a.txt'), 'utf8'), 'one/shop')
  rmSync(path.join(other, '.git/objects'), { recursive: true, force: true })
  mkdirSync(path.join(other, '.git/objects'))
  await assert.rejects(refreshCopy(data, key, [{ name: 'shop', path: other }]))
  assert.throws(() => readdirSync(copy))

  // The folder cannot even say which commit it is on.
  await refreshCopy(data, key, [{ name: 'shop', path: first }])
  rmSync(path.join(other, '.git/HEAD'))
  await assert.rejects(refreshCopy(data, key, [{ name: 'shop', path: other }]))
  assert.throws(() => readdirSync(copy))

  await refreshCopy(data, key, [{ name: 'shop', path: first }])
  await dropCopies(data, 'team', 'project')
  assert.throws(() => readdirSync(copy))
})
