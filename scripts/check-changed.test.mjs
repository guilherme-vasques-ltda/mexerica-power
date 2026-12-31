// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { farTests } from './check-changed/far-tests.mjs'
import { remembering, stepKey } from './check-changed/memo.mjs'
import { planSteps, reminders } from './check-changed/plan.mjs'
import { importsOf, relatedTests } from './check-changed/related-tests.mjs'

const names = (files, options) => planSteps(files, options).map((step) => step.name)

test('a documentation change only checks the format', () => {
  assert.deepEqual(names(['docs/releases.md']), ['format'])
})

test('a backend change is linted from its own folder and checks the route table', () => {
  const steps = planSteps(['apps/backend/src/mexerica/projects/routes.ts'])
  const lint = steps.find((step) => step.name === 'lint apps/backend')

  assert.equal(lint.cwd, 'apps/backend')
  assert.ok(lint.command.includes('src/mexerica/projects/routes.ts'))
  assert.ok(steps.some((step) => step.name === 'route and collection tables'))
  assert.ok(!steps.some((step) => step.name.startsWith('env vars')))
})

test('a config change checks .env.example and the production recipe', () => {
  const found = names(['apps/backend/src/config/server.ts'])

  assert.ok(found.includes('env vars match .env.example'))
  assert.ok(found.includes('production recipe has every flag'))
})

test('a locale change checks the languages, and does not lint JSON', () => {
  const found = names(['apps/desktop/src/i18n/locales/en.json'])

  assert.ok(found.includes('i18n (21 languages)'))
  assert.ok(!found.some((name) => name.startsWith('lint')))
})

test('--fix rewrites the format and never raises a layer ceiling', () => {
  const steps = planSteps(['apps/desktop/electron/main.ts'], { fix: true })

  assert.ok(steps.find((step) => step.name === 'format').command.includes('--write'))
  assert.ok(!steps.some((step) => step.command.includes('--update')))
})

test('new texts without a guide are pointed out', () => {
  const locale = 'apps/desktop/src/i18n/locales/pt-BR.json'
  const guide =
    'apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/conversations.md'
  const read = () => ''

  assert.equal(reminders([locale], read).length, 1)
  assert.deepEqual(reminders([locale, guide], read), [])
  assert.deepEqual(reminders(['docs/releases.md'], read), [])
})

test('a screen that reads data and ignores a failed read is pointed out', () => {
  const screen = 'apps/desktop/src/mexerica/projects/RecentNotes.tsx'

  assert.equal(reminders([screen], () => 'const notes = useQuery(q); notes.isSuccess').length, 1)
  assert.deepEqual(
    reminders([screen], () => 'const { isError } = useQuery(q)'),
    [],
  )
  assert.deepEqual(
    reminders([screen.replace('.tsx', '.test.tsx')], () => 'useQuery('),
    [],
  )
})

test('an iPhone change is told that no pull request check compiles it', () => {
  const read = () => ''

  assert.match(
    reminders(['apps/ios/nuphos-ios/Mexerica/Voice/LiveCall.swift'], read)[0],
    /mexerica-prova-ios\.yml/u,
  )
  assert.deepEqual(reminders(['docs/releases/ios/0.84.0.md'], read), [])
})

test('a test is related when it imports or mocks the changed file', () => {
  assert.deepEqual(
    importsOf(
      'src/mexerica/projects/ProjectForm.test.tsx',
      "import { x } from './ProjectForm'\nmock.module('../notes/list.ts', f)\nawait import('@/lib/a')\nimport 'react'",
    ),
    ['src/mexerica/projects/ProjectForm', 'src/mexerica/notes/list', 'src/lib/a'],
  )
})

test('related tests skip MongoDB suites and use the runner CI uses', () => {
  const backend = relatedTests('apps/backend', ['apps/backend/src/config/env.ts'])
  const desktop = relatedTests('apps/desktop', ['apps/desktop/src/i18n/jobWords.test.ts'])

  assert.ok(backend.some(({ test: name }) => name === 'src/config/env.test.ts'))
  assert.ok(backend.every(({ test: name }) => !name.endsWith('.mongo.test.ts')))
  assert.equal(desktop[0].command[0], 'node')
  assert.deepEqual(relatedTests('apps/desktop', ['apps/backend/src/config/env.ts']), [])
})

test('a test that reaches the change through other files is found, a mock of what the change uses first', () => {
  const imports = new Map([
    ['src/menu.ts', ['src/api']],
    ['src/bar.ts', ['src/menu']],
    ['src/near.test.ts', ['src/bar']],
    ['src/page.ts', ['src/bar']],
    ['src/mocks.test.ts', ['src/page', 'src/api']],
    ['src/other.test.ts', ['src/api']],
  ])
  const mocks = { 'src/mocks.test.ts': ['src/api'], 'src/other.test.ts': ['src/api'] }

  assert.deepEqual(
    farTests({
      imports,
      code: ['src/menu.ts'],
      bare: (file) => file.replace(/\.ts$/u, ''),
      mocksIn: (file) => mocks[file] ?? [],
    }),
    ['src/mocks.test.ts', 'src/near.test.ts'],
  )
})

test('a step that passed is not run again until something it reads changes', async () => {
  const hashes = { 'apps/backend/src/a.ts': '1', 'deploy/x.yml': '1' }
  const step = { name: 'lint', command: ['eslint', 'src/a.ts'], ignores: /^deploy\//u }
  let saved = null
  let runs = 0
  const state = {
    read: () => saved,
    write: (value) => {
      saved = structuredClone(value)
    },
  }
  const check = (one = step, during = () => {}) =>
    remembering(
      () => {
        runs++
        during()

        return Promise.resolve({ name: 'lint', code: one.code ?? 0, output: 'fine' })
      },
      state,
      (each) => stepKey(each, 'main', hashes),
    )(one)

  await check({ ...step, code: 1 })
  await check()
  assert.equal(runs, 2, 'a failure is not remembered')
  assert.equal((await check()).again, true)
  assert.equal((await check({ ...step, command: ['eslint', '--fix', 'src/a.ts'] })).again, true)
  hashes['deploy/x.yml'] = '2'
  assert.equal((await check()).again, true)
  hashes['apps/backend/src/a.ts'] = '2'
  await check(step, () => {
    hashes['apps/backend/src/a.ts'] = '3'
  })
  await check()
  assert.equal(runs, 4, 'an edit made while it ran is checked next time')
})

test('the key of a step follows the commit the branch left main at, and deleted files', () => {
  const step = { command: ['eslint'] }

  assert.notEqual(stepKey(step, 'a', {}), stepKey(step, 'b', {}))
  assert.notEqual(stepKey(step, 'a', { 'x.ts': '1' }), stepKey(step, 'a', { 'x.ts': null }))
})
