import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { outcomeOf, partOf, planParts, secondsOf, selectSuites, verdictOf } from './db-tests.mjs'

const src = 'apps/backend/src'
const sources = new Map([
  [`${src}/lib/db.ts`, ''],
  [`${src}/lib/index.ts`, "export * from './db'"],
  [`${src}/a/store.ts`, "import { db } from '@/lib'"],
  [`${src}/a/store.mongo.test.ts`, "const store = await import('./store')"],
  [`${src}/b/rule.ts`, ''],
  [`${src}/b/rule.mongo.test.ts`, "import { rule } from './rule'"],
  [`${src}/b/rule.test.ts`, "import { rule } from './rule'"],
  [`${src}/c/queue.test.ts`, 'const url = process.env.TEST_REDIS_URL'],
])
const all = [
  `${src}/a/store.mongo.test.ts`,
  `${src}/b/rule.mongo.test.ts`,
  `${src}/c/queue.test.ts`,
]

test('a change selects the suites that reach it, through any number of imports', () => {
  assert.deepEqual(selectSuites(sources, [`${src}/lib/db.ts`]), [all[0]])
  assert.deepEqual(selectSuites(sources, [`${src}/b/rule.ts`]), [all[1]])
  assert.deepEqual(selectSuites(sources, [all[2]]), [all[2]])
  assert.deepEqual(selectSuites(sources, ['apps/desktop/src/x.ts', 'apps/backend/README.md']), [])
})

test('a general change selects every suite that needs a database, and only those', () => {
  for (const path of [
    '.bun-version',
    'apps/backend/bun.lock',
    'apps/backend/src/test-preload.ts',
    'apps/backend/src/b/policy.json',
    '.github/workflows/mexerica-db-tests.yml',
    'scripts/mexerica/db-tests.mjs',
  ])
    assert.deepEqual(selectSuites(sources, [path]), all)
  assert.deepEqual(selectSuites(sources, null), all)
})

test('the parts share every suite once, by weight', () => {
  const weights = { a: 9, b: 5, c: 4, d: 1 }
  const parts = [1, 2].map((part) => partOf(['a', 'b', 'c', 'd'], (s) => weights[s], part, 2))

  assert.deepEqual(parts, [
    ['a', 'd'],
    ['b', 'c'],
  ])
})

test('a round takes as many machines as its suites are worth, up to six', () => {
  const suites = (count) => Array.from({ length: count }, (_, i) => `${src}/s${i}.mongo.test.ts`)

  assert.deepEqual(planParts([]), [])
  assert.deepEqual(planParts(suites(1)), [1])
  assert.deepEqual(planParts(suites(150)), [1, 2])
  assert.deepEqual(planParts(suites(5000)), [1, 2, 3, 4, 5, 6])
})

test('a suite known to be slow weighs more, and every one named still exists', () => {
  const slow = `${src}/lib/crash-reports.mongo.test.ts`

  assert.ok(secondsOf(slow) > secondsOf(`${src}/b/rule.mongo.test.ts`))
  const script = readFileSync(new URL('db-tests.mjs', import.meta.url), 'utf8')
  const named = [...script.matchAll(/^ {2}'(src\/[^']+\.test\.ts)': \d+,$/gm)].map((m) => m[1])

  assert.ok(named.length > 0)
  for (const path of named)
    assert.ok(existsSync(new URL(`../../apps/backend/${path}`, import.meta.url)), path)
})

test('a failure or a skipped test is not a pass', () => {
  assert.equal(verdictOf(0, '(pass) one [1.00ms]\n').ok, true)
  assert.deepEqual(verdictOf(1, '(fail) a > b [5.20ms]\n(fail) a > b [5.20ms]\n'), {
    ok: false,
    failed: ['a > b'],
    skipped: [],
  })
  assert.deepEqual(verdictOf(0, '(skip) c\n'), { ok: false, failed: [], skipped: ['c'] })
  assert.equal(verdictOf(null, '').ok, false)
})

test('only a failure that repeats and is not listed is new', () => {
  const ok = { ok: true }
  const bad = { ok: false, failed: ['a'], skipped: ['b'] }

  assert.equal(outcomeOf('s', [ok], {}), 'passed')
  assert.equal(outcomeOf('s', [bad, ok], {}), 'unstable')
  assert.equal(outcomeOf('s', [bad, bad], {}), 'new')
  assert.equal(outcomeOf('s', [bad, bad], { s: { a: 'MEP-1' } }), 'new')
  assert.equal(outcomeOf('s', [bad, bad], { s: { a: 'MEP-1', b: 'no service' } }), 'known')
  assert.equal(outcomeOf('s', [bad, bad], { s: { '*': 'MEP-1' } }), 'known')
  // It broke before naming a test.
  const crash = { ok: false, failed: [], skipped: [] }

  assert.equal(outcomeOf('s', [crash, crash], { s: { '*': 'MEP-1' } }), 'new')
})

test('a new round cancels only an older one of the same event and pull request or branch', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/mexerica-db-tests.yml', import.meta.url),
    'utf8',
  )

  assert.match(
    workflow,
    /^concurrency:\n {2}group: mexerica-db-tests-\$\{\{ github\.event_name \}\}-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}\n {2}cancel-in-progress: true$/m,
  )
})
