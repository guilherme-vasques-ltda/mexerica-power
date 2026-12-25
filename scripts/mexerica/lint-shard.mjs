// One part of an app's `eslint .`, to lint on several machines at once: node lint-shard.mjs <part>
// <parts>, from the app's directory. Every file is in exactly one part, under the app's own config,
// so together the parts find the same errors. Rules set to warn never fail the check: not run.
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { partOf } from './db-tests.mjs'

const LINTED = /\.[cm]?[jt]sx?$/
// Most test files are linted without type information, so a byte of them costs less.
const TEST = /\.test\.[cm]?[jt]sx?$/

/** The biggest file first, each to the part with the least so far. */
export const weigh = (path, bytes) => (TEST.test(path) ? bytes / 3 : bytes)

/** The tracked files `eslint .` lints in this directory. */
export async function lintedFiles(eslint, tracked) {
  const kept = []

  for (const path of tracked) {
    if (!LINTED.test(path)) continue
    // ESLint has no config for a path it ignores, nor for one no `files` pattern names.
    if ((await eslint.calculateConfigForFile(path)) !== undefined) kept.push(path)
  }

  return kept
}

async function main([part, parts]) {
  if (!(Number(part) >= 1 && Number(part) <= Number(parts))) {
    console.error('usage: lint-shard.mjs <part> <parts>')
    process.exit(2)
  }
  const cwd = process.cwd()
  const entry = createRequire(join(cwd, 'package.json')).resolve('eslint')
  const { ESLint } = await import(pathToFileURL(entry).href)
  const eslint = new ESLint({ cwd, ruleFilter: ({ severity }) => severity === 2 })
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd, maxBuffer: 1 << 28 })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
  const files = await lintedFiles(eslint, tracked)
  const bytes = (path) => weigh(path, statSync(join(cwd, path)).size)
  const mine = partOf(files, bytes, Number(part), Number(parts))

  if (mine.length === 0) throw new Error(`No files to lint in part ${part} of ${parts}`)
  const results = await eslint.lintFiles(mine)
  const output = await (await eslint.loadFormatter('stylish')).format(results)

  if (output) console.log(output)
  console.log(`Linted ${mine.length} of ${files.length} files (part ${part} of ${parts}).`)

  return results.some((result) => result.errorCount > 0) ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2))
