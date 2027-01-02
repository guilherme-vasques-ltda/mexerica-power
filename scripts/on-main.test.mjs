// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

test('runs on main without the change, leaves the change alone and keeps the exit code', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'on-main-test-'))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: root,
      encoding: 'utf8',
    })

  const onMain = (...args) =>
    spawnSync('node', ['scripts/on-main.mjs', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: 'true' },
    })

  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(path.join(root, 'scripts/check-changed'), { recursive: true })
  for (const file of ['on-main.mjs', 'check-changed/room.mjs']) {
    cpSync(path.join(import.meta.dirname, file), path.join(root, 'scripts', file))
  }
  writeFileSync(path.join(root, 'old.txt'), 'before')
  git('init', '--quiet', '-b', 'main')
  git('add', '.')
  git('-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'chore: start')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  writeFileSync(path.join(root, 'old.txt'), 'after')
  writeFileSync(path.join(root, 'new.txt'), 'new')

  const listed = onMain('.', 'sh', '-c', 'cat old.txt; ls')

  assert.equal(listed.status, 0)
  assert.match(listed.stdout, /^before/u)
  assert.doesNotMatch(listed.stdout, /new\.txt/u)
  assert.equal(onMain('.', 'sh', '-c', 'exit 3').status, 3)
  assert.ok(existsSync(path.join(root, 'new.txt')))
  assert.equal(git('worktree', 'list').trim().split('\n').length, 1)
})
