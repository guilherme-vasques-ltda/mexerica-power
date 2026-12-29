#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs the tests that reach a changed file, each in its own process: their module mocks are process-wide.
import { spawn } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { farTests } from './far-tests.mjs'
import { ROOT } from './tree.mjs'

const LIMIT = 40
const AT_ONCE = Math.max(1, Math.min(4, os.availableParallelism() - 1))
const NODE_TEST = [
  'node',
  '--experimental-strip-types',
  '--experimental-test-module-mocks',
  '--test',
]
const APPS = {
  'apps/backend': {
    files: 'src/**/*.ts',
    tests: 'src/**/*.test.ts',
    runner: () => ['bun', 'test'],
  },
  'apps/desktop': {
    files: '{src,electron,shared}/**/*.{ts,tsx}',
    tests: '{src,electron}/**/*.test.{ts,tsx}',
    runner: (test) => (test.endsWith('.tsx') ? ['bun', 'test'] : NODE_TEST),
  },
}

const bare = (file) => file.replace(/\.(?:tsx?|mts|jsx?|mjs)$/u, '')

const NAMED = /(?:from|import|import\(|mock\.module\()\s*['"]([^'"]+)['"]/gu
const MOCKED = /mock\.module\(\s*['"]([^'"]+)['"]/gu

/** The files of the app that a test names in an import, `import()` or `mock.module()`, without extension. */
export function importsOf(test, text, pattern = NAMED) {
  const names = [...text.matchAll(pattern)]

  return names.flatMap(([, name]) => {
    if (name.startsWith('@/')) return [bare(path.join('src', name.slice(2)))]

    return name.startsWith('.') ? [bare(path.join(path.dirname(test), name))] : []
  })
}

/** Tests of one app touched by the change: those next to a changed file, those that import one, then the far ones. */
export function relatedTests(app, files, read = (file) => readFileSync(file, 'utf8')) {
  const changed = files
    .filter((file) => file.startsWith(`${app}/`))
    .map((f) => path.relative(app, f))

  if (changed.length === 0) return []
  const targets = new Set(
    changed.flatMap((file) => [bare(file), bare(file).replace(/\/index$/u, '')]),
  )
  const folders = new Set(changed.map((file) => path.dirname(file)))

  const cwd = path.join(ROOT, app)
  const importsIn = (file, pattern) => importsOf(file, read(path.join(cwd, file)), pattern)
  const tests = globSync(APPS[app].tests, { cwd }).filter(
    (test) => !test.endsWith('.mongo.test.ts'),
  )
  const near = tests
    .filter((test) => changed.includes(test) || importsIn(test).some((name) => targets.has(name)))
    .toSorted((a, b) => folders.has(path.dirname(b)) - folders.has(path.dirname(a)))
  const code = changed.filter((file) => !file.includes('.test.'))
  const imports = new Map(globSync(APPS[app].files, { cwd }).map((file) => [file, importsIn(file)]))
  const far = farTests({ imports, code, bare, mocksIn: (test) => importsIn(test, MOCKED) }).filter(
    (test) => tests.includes(test),
  )

  return [...near, ...far.filter((test) => !near.includes(test))].map((test) => ({
    app,
    test,
    command: [...APPS[app].runner(test), `./${test}`],
  }))
}

function run({ app, test, command }) {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { cwd: path.join(ROOT, app) })
    let output = ''

    const collect = (chunk) => {
      output += chunk
    }

    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) =>
      resolve({ name: `${app}/${test}`, code: 1, output: error.message }),
    )
    child.on('close', (code) => resolve({ name: `${app}/${test}`, code, output }))
  })
}

async function main(files) {
  const all = Object.keys(APPS).flatMap((app) => relatedTests(app, files))
  const queue = all.slice(0, LIMIT)
  const again = []
  const failed = []

  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { code } = await run(next)

      if (code !== 0) again.push(next)
    }
  }

  await Promise.all(Array.from({ length: AT_ONCE }, worker))

  // Some UI tests depend on timing and fail on a busy machine, so a failure counts only when it repeats alone.
  for (const test of again) {
    const { name, code, output } = await run(test)

    if (code === 0) continue
    failed.push(name)
    console.log(`${name} failed:\n${output.split('\n').slice(-14).join('\n')}`)
  }
  const left = Math.max(0, all.length - LIMIT)
  const more = left > 0 ? `; ${left} more were not run` : ''

  console.log(
    `${all.length - left} test files that reach the change ran, ${failed.length} failed${more}. Tests that need MongoDB were left out.`,
  )

  return failed.length === 0
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit((await main(process.argv.slice(2))) ? 0 : 1)
}
