import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { outcomeOf, partOf, selectSuites, verdictOf } from './db-tests.mjs'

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
  const [, template] = workflow.match(
    /^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: true$/m,
  )
  const group = (github) =>
    template.replace(/\$\{\{ (.+?) \}\}/g, (_, expression) =>
      new Function('github', `return ${expression}`)({ event: { pull_request: {} }, ...github }),
    )
  const main = { ref: 'refs/heads/main' }
  const pull = (number) => ({
    event_name: 'pull_request',
    ref: `refs/pull/${number}/merge`,
    event: { pull_request: { number } },
  })

  assert.notEqual(
    group({ ...main, event_name: 'schedule' }),
    group({ ...main, event_name: 'workflow_dispatch' }),
  )
  assert.notEqual(group(pull(1)), group(pull(2)))
  assert.equal(group(pull(1)), group(pull(1)))
})
