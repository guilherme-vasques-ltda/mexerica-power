#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// PostToolUse hook: tells the agent right away when its edit takes a file past the max-lines limit.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const LIMIT = 300
const LINTED =
  /\/apps\/(?:backend|desktop)\/(?:src|electron|shared|scripts)\/.*\.(?:ts|tsx|js|mjs)$/u
const EXEMPT = /\.test\.[^/]+$|\/lib\/test\//u

/** Counts like ESLint's max-lines: a final newline does not start another line. */
const countLines = (text) => text.replace(/\n$/u, '').split('\n').length

/** The warning for this edit, or null. A file already over the limit before the edit is a known exception. */
export function warningFor(file, now, before) {
  if (!LINTED.test(file) || EXEMPT.test(file)) return null
  const lines = countLines(now)

  if (lines <= LIMIT || (before !== null && countLines(before) > LIMIT)) return null

  return `${path.basename(file)} now has ${lines} lines and CI rejects more than ${LIMIT}. Before you finish, move a cohesive part of it to a new file beside it. Do not squeeze lines or drop comments to fit.`
}

function committedVersion(file) {
  const shown = spawnSync('git', ['show', `HEAD:./${path.basename(file)}`], {
    cwd: path.dirname(file),
    encoding: 'utf8',
  })

  return shown.status === 0 ? shown.stdout : null
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = JSON.parse(readFileSync(0, 'utf8')).tool_input?.file_path ?? ''
  const reason = existsSync(file)
    ? warningFor(file, readFileSync(file, 'utf8'), committedVersion(file))
    : null

  if (reason) console.log(JSON.stringify({ decision: 'block', reason }))
}
