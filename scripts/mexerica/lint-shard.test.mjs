import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { lintedFiles, ownProjectLast, weigh } from './lint-shard.mjs'

const script = fileURLToPath(new URL('lint-shard.mjs', import.meta.url))

test('only code that ESLint has a config for is linted', async () => {
  const eslint = {
    calculateConfigForFile: async (path) => (path.startsWith('dist/') ? undefined : {}),
  }

  assert.deepEqual(
    await lintedFiles(eslint, ['a.ts', 'b.test.tsx', 'c.mjs', 'd.md', 'dist/e.js', 'f.json']),
    ['a.ts', 'b.test.tsx', 'c.mjs'],
  )
})

test('a test file weighs less than a source file of its size', () => {
  assert.ok(weigh('a.test.ts', 300) < weigh('a.ts', 300))
})

test('the files of a folder with its own tsconfig.json are linted last', () => {
  assert.deepEqual(
    ownProjectLast(
      ['chrome/a.ts', 'src/b.ts', 'chrome/c.ts', 'chromed.ts'],
      ['tsconfig.json', 'chrome/tsconfig.json', 'src/b.ts'],
    ),
    ['src/b.ts', 'chromed.ts', 'chrome/a.ts', 'chrome/c.ts'],
  )
})

test('a rule set to error fails the part, and a rule set to warn is not run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lint-shard-'))
  const installed = join(createRequire(import.meta.url).resolve('eslint/package.json'), '..')
  const lint = (code) => {
    writeFileSync(join(dir, 'a.js'), code)
    try {
      return { code: 0, out: execFileSync('node', [script, '1', '1'], { cwd: dir }).toString() }
    } catch (error) {
      return { code: error.status, out: String(error.stdout) }
    }
  }

  try {
    mkdirSync(join(dir, 'node_modules'))
    symlinkSync(installed, join(dir, 'node_modules', 'eslint'), 'junction')
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }')
    writeFileSync(
      join(dir, 'eslint.config.js'),
      "export default [{ files: ['a.js'], rules: { 'no-var': 'error', eqeqeq: 'warn' } }]",
    )
    writeFileSync(join(dir, 'a.js'), '')
    execFileSync('git', ['init', '-q'], { cwd: dir })
    execFileSync('git', ['add', 'a.js'], { cwd: dir })
    const failed = lint('var a = 1 == 2\n')

    assert.equal(failed.code, 1)
    assert.match(failed.out, /no-var/)
    assert.doesNotMatch(failed.out, /eqeqeq/)
    assert.equal(lint('export const a = 1 == 2\n').code, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a part finds its own errors, and the parts together lint every file once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lint-shard-'))
  const run = (part) => {
    try {
      return { code: 0, out: execFileSync('node', [script, part, '2'], { cwd: dir }).toString() }
    } catch (error) {
      return { code: error.status, out: String(error.stdout) }
    }
  }

  try {
    // A stand-in for the app's own ESLint: it reports the file whose name says so.
    const eslint = join(dir, 'node_modules', 'eslint')

    execFileSync('mkdir', ['-p', eslint])
    writeFileSync(join(eslint, 'package.json'), '{ "name": "eslint", "main": "index.js" }')
    writeFileSync(
      join(eslint, 'index.js'),
      `exports.ESLint = class {
        async calculateConfigForFile() { return {} }
        async lintFiles(files) { return files.map((f) => ({ f, errorCount: f === 'bad.ts' ? 1 : 0 })) }
        async loadFormatter() { return { format: (r) => r.map((x) => 'saw ' + x.f).join('\\n') } }
      }`,
    )
    writeFileSync(join(dir, 'package.json'), '{}')
    for (const name of ['bad.ts', 'b.ts', 'c.ts', 'd.ts']) writeFileSync(join(dir, name), '1\n')
    execFileSync('git', ['init', '-q'], { cwd: dir })
    execFileSync('git', ['add', '*.ts'], { cwd: dir })
    const runs = [run('1'), run('2')]
    const seen = runs.flatMap(({ out }) => [...out.matchAll(/^saw (.*)$/gm)].map((m) => m[1]))

    assert.deepEqual(seen.sort(), ['b.ts', 'bad.ts', 'c.ts', 'd.ts'])
    for (const { code, out } of runs) assert.equal(code, out.includes('saw bad.ts') ? 1 : 0)
    assert.equal(run('3').code, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
