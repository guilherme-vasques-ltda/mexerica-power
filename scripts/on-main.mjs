#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// `bun run on:main <folder> <command…>`: runs it on main without your change, new files included, in a throwaway checkout.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { noRoom } from './check-changed/room.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const [folder, ...command] = process.argv.slice(2)

if (command.length === 0) {
  console.error(
    'Usage: bun run on:main <folder> <command…>, e.g. bun run on:main apps/backend bun test src/x.test.ts',
  )
  process.exit(2)
}
const missing = noRoom()

if (missing) {
  console.error(`Not started, no room on this machine: ${missing}.`)
  process.exit(2)
}
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
const base = git('merge-base', 'HEAD', 'origin/main')
const parent = mkdtempSync(path.join(os.tmpdir(), 'on-main-'))
const checkout = path.join(parent, 'repo')
let status

try {
  git('worktree', 'add', '--quiet', '--detach', checkout, base)

  for (const place of ['.', 'apps/backend', 'apps/desktop']) {
    const modules = path.join(ROOT, place, 'node_modules')

    if (existsSync(modules)) symlinkSync(modules, path.join(checkout, place, 'node_modules'))
  }
  const done = spawnSync(command[0], command.slice(1), {
    cwd: path.join(checkout, folder),
    stdio: 'inherit',
  })

  if (done.error) console.error(done.error.message)
  status = done.status ?? 1
  console.log(`\nexit ${status} on main (${base.slice(0, 10)}), without your change`)
} finally {
  git('worktree', 'remove', '--force', checkout)
  rmSync(parent, { recursive: true, force: true })
}
process.exit(status)
