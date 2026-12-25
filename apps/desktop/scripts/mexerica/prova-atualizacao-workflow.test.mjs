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

test('it runs only from main and takes the new version only from a finished release run of main', () => {
  const { if: when, steps } = workflow.jobs.windows
  const check = steps.findIndex((step) => step.name === 'Check where the new version comes from')
  const download = steps.findIndex((step) => step.uses?.startsWith('actions/download-artifact@'))

  assert.match(when, /github\.ref == 'refs\/heads\/main'/u)
  assert.ok(check !== -1 && check < download)
  assert.ok(
    steps[check].run.includes(
      '".github/workflows/mexerica-envio-desktop.yml workflow_dispatch $GITHUB_REPOSITORY main success"',
    ),
  )
})

test('nothing is run from the folder the files of the other run are put in', () => {
  const { steps } = workflow.jobs.windows
  const download = steps.find((step) => step.uses?.startsWith('actions/download-artifact@'))

  assert.equal(download.with.path, 'prova/site')
  for (const step of steps) {
    assert.doesNotMatch(step['working-directory'] ?? '', /site/u)
    assert.doesNotMatch(step.run ?? '', /cd site|prova\\site/u)
  }
})

test('the installed app is opened with no switch it refuses', () => {
  const guard = readFileSync(
    new URL('../../electron/main/mexerica/packaged-debug-guard.ts', import.meta.url),
    'utf8',
  )
  const list = /FORBIDDEN_SWITCHES = new Set\(\[([^\]]+)\]/u.exec(guard)[1]
  const refused = [...list.matchAll(/'([^']+)'/gu)].map(([, name]) => name)
  const { run } = workflow.jobs.windows.steps.find((step) => step.run?.includes('$antigo ='))
  const start = run.slice(run.indexOf('$antigo ='))
  const switches = [...start.matchAll(/--([a-z-]+)/gu)].map(([, name]) => name)

  assert.ok(refused.includes('ignore-certificate-errors'))
  assert.ok(switches.includes('host-resolver-rules'))
  for (const name of switches) assert.ok(!refused.includes(name), `--${name}`)
})
