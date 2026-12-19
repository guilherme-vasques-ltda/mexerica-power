#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')
const SCRIPT_EXTENSIONS = new Set(['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'])
const MODULE_TAG = '\0module'

/** Returns groups of tracked paths that collide on case-insensitive filesystems (files, folders, script stems). */
export function findCaseClashes(paths) {
  const groups = new Map()
  const record = (entry) => {
    const key = entry.normalize('NFC').toLowerCase()
    let seen = groups.get(key)

    if (!seen) {
      seen = new Set()
      groups.set(key, seen)
    }
    seen.add(entry)
  }

  for (const file of paths) {
    const parts = file.split('/')

    for (let i = 1; i <= parts.length; i++) record(parts.slice(0, i).join('/'))

    const base = parts.at(-1) ?? ''
    const dot = base.lastIndexOf('.')

    if (dot > 0 && SCRIPT_EXTENSIONS.has(base.slice(dot + 1).toLowerCase())) {
      const name = base.slice(0, dot)
      const dir = parts.slice(0, -1).join('/')
      const stem = dir ? `${dir}/${name}` : name

      record(`${stem}${MODULE_TAG}`)
      if (name.toLowerCase() === 'index' && dir) record(`${dir}${MODULE_TAG}`)
    }
  }

  return [...groups.values()]
    .filter((entries) => entries.size > 1)
    .map((entries) => [...entries].map((entry) => entry.replace(MODULE_TAG, '')).sort())
    .sort((a, b) => a[0].localeCompare(b[0]))
}

/** Lists git-tracked files in `cwd` using NUL-delimited output. */
export function listTrackedFiles(cwd = REPO_ROOT) {
  const raw = execFileSync('git', ['ls-files', '-z'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })

  return raw.split('\0').filter(Boolean)
}

function main() {
  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : REPO_ROOT
  const files = listTrackedFiles(targetDir)
  const clashes = findCaseClashes(files)

  for (const clash of clashes) {
    console.error(
      `::error::Case-insensitive path collision (breaks macOS/Windows): ${clash.join(', ')}`,
    )
  }

  if (clashes.length > 0) process.exit(1)
  console.log(`No case-insensitive path collisions (${files.length} tracked files).`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main()
