// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What changed in this checkout since main, and whether that exact state already passed the check.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const ROOT = path.resolve(import.meta.dirname, '../..')

const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim()

export const readFile = (file) => readFileSync(path.join(ROOT, file), 'utf8')

export function changedFiles() {
  const base = git('merge-base', 'HEAD', 'origin/main') || 'HEAD'
  const names = `${git('diff', '--name-only', base)}\n${git('ls-files', '--others', '--exclude-standard')}`

  return [...new Set(names.split('\n'))].filter((file) => file && existsSync(path.join(ROOT, file)))
}

/** Same files with the same content give the same value, committed or not. */
export function fingerprint(files = changedFiles()) {
  const hash = createHash('sha256')

  for (const file of files.toSorted())
    hash.update(`${file}\0`).update(readFileSync(path.join(ROOT, file)))

  return hash.digest('hex')
}

/** A small JSON file kept inside .git, so it is never committed and each worktree has its own. */
export function stateFile(name) {
  const file = path.resolve(ROOT, git('rev-parse', '--git-path', `agent-check/${name}.json`))

  return {
    read: () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null),
    write: (value) => {
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(value))
    },
  }
}

export const lastPass = stateFile('last-pass')
