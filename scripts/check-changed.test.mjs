// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { planSteps, reminders } from './check-changed/plan.mjs'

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
