import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

import { baselinePath, classifyPath } from './visible-brand-policy.mjs'

const git = (repo, args, input) =>
  execFileSync('git', ['--no-replace-objects', '-C', repo, ...args], {
    input,
    maxBuffer: 128 << 20,
  })
const records = (buffer) => buffer.toString('utf8').split('\0').filter(Boolean)
const regular = /^100(?:644|755)$/

export function revisions(repo, base, head) {
  const resolveCommit = (ref) =>
    git(repo, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])
      .toString()
      .trim()
  const baseCommit = resolveCommit(base)
  const headCommit = resolveCommit(head)

  return [git(repo, ['merge-base', baseCommit, headCommit]).toString().trim(), headCommit]
}

function tree(repo, revision) {
  return records(git(repo, ['ls-tree', '-r', '-z', revision])).map((record) => {
    const tab = record.indexOf('\t')
    const [mode, , object] = record.slice(0, tab).split(' ')

    return { mode, object, path: record.slice(tab + 1) }
  })
}

function tracked(repo) {
  return records(git(repo, ['ls-files', '--stage', '-z'])).map((record) => {
    const tab = record.indexOf('\t')
    const [mode, , stage] = record.slice(0, tab).split(' ')

    if (stage !== '0')
      throw new Error('Resolve unmerged index entries before auditing the worktree')

    return { mode, path: record.slice(tab + 1) }
  })
}

function readWorktree(repo, path) {
  const absolute = join(repo, path)

  try {
    if (!lstatSync(absolute).isFile()) return null
    if (
      relative(repo, realpathSync(dirname(absolute)))
        .split(sep)
        .join('/') !== dirname(path)
    ) {
      return null
    }

    return readFileSync(absolute)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

export function snapshot(repo, revision, cache = new Map()) {
  const entries = revision ? tree(repo, revision) : tracked(repo)
  const files = new Map()

  for (const { path, mode, object } of entries) {
    if (path !== baselinePath && !classifyPath(path)) continue
    const bytes = regular.test(mode)
      ? revision
        ? cache.get(object)
        : readWorktree(repo, path)
      : null

    files.set(path, { object, bytes, unsupported: !regular.test(mode) })
  }
  if (revision) readBlobs(repo, files, cache)

  return files
}

function readBlobs(repo, files, cache) {
  const missing = [
    ...new Set(
      [...files.values()].filter((file) => file.bytes === undefined).map((file) => file.object),
    ),
  ]

  for (let start = 0; start < missing.length; start += 128) {
    const objects = missing.slice(start, start + 128)
    const batch = git(repo, ['cat-file', '--batch'], `${objects.join('\n')}\n`)
    let offset = 0

    for (const object of objects) {
      const end = batch.indexOf(10, offset)
      const [id, type, size] = batch.toString('ascii', offset, end).split(' ')
      const next = end + 1 + Number(size)

      if (id !== object || type !== 'blob' || batch[next] !== 10)
        throw new Error('Unreadable Git blob')
      cache.set(object, batch.subarray(end + 1, next))
      offset = next + 1
    }
  }
  for (const file of files.values()) {
    if (file.bytes === undefined) file.bytes = cache.get(file.object)
  }
}
