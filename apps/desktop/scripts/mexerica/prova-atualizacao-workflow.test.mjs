import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import yaml from 'js-yaml'

const source = readFileSync(
  new URL('../../../../.github/workflows/mexerica-prova-atualizacao-windows.yml', import.meta.url),
  'utf8',
)
const workflow = yaml.load(source)

test('the Windows update proof is dispatched by hand, only reads and uses no secret', () => {
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch'])
  assert.deepEqual(workflow.permissions, {})
  assert.deepEqual(Object.keys(workflow.jobs), ['windows'])
  assert.deepEqual(workflow.jobs.windows.permissions, { contents: 'read', actions: 'read' })
  assert.equal(workflow.jobs.windows.environment, undefined)
  assert.doesNotMatch(source, /\bsecrets\b/u)
})

test('the inputs reach the scripts as variables, never as script text', () => {
  for (const step of workflow.jobs.windows.steps) assert.doesNotMatch(step.run ?? '', /\$\{\{/u)
})

test('every action is pinned to a commit and the checkout keeps no credential', () => {
  const uses = workflow.jobs.windows.steps.filter((step) => step.uses)

  for (const step of uses) assert.match(step.uses, /@[0-9a-f]{40}$/u)
  assert.equal(uses[0].with['persist-credentials'], false)
})
