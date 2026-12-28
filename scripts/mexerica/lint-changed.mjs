// Lints the files of an app that a pull request changes: node lint-changed.mjs <base-rev>, from the
// app's directory. main lints every file after the merge (lint-shard.mjs). Only errors fail.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const LINTED = /\.[cm]?[jt]sx?$/

const base = process.argv[2]

if (!base) {
  console.error('usage: lint-changed.mjs <base-rev>')
  process.exit(2)
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim()
const app = git('rev-parse', '--show-prefix')
const range = `${git('merge-base', base, 'HEAD')}..HEAD`
const changed = git('diff', '-z', '--name-only', '--no-renames', range).split('\0').filter(Boolean)
const files = changed
  .filter((path) => path.startsWith(app) && LINTED.test(path))
  .map((path) => path.slice(app.length))
  .filter((path) => existsSync(path))

if (files.length === 0) {
  console.log('No file to lint.')
  process.exit(0)
}
console.log(`${files.length} changed files.`)
const eslint = createRequire(join(process.cwd(), 'package.json')).resolve('eslint/package.json')
const { status } = spawnSync(
  'node',
  [join(dirname(eslint), 'bin/eslint.js'), '--quiet', '--no-warn-ignored', '--', ...files],
  { stdio: 'inherit' },
)

process.exit(status ?? 1)
