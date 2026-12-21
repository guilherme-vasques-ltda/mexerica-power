import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import yaml from 'js-yaml'

const workflow = yaml.load(
  readFileSync(
    new URL('../../../../.github/workflows/mexerica-envio-desktop.yml', import.meta.url),
    'utf8',
  ),
)
const TOOLS = '${{ github.workspace }}/.ferramentas/apps/desktop'
const WORKFLOW_SHA = '${{ github.workflow_sha }}'
const checkouts = (job) =>
  workflow.jobs[job].steps.filter((step) => step.uses?.startsWith('actions/checkout@'))
const index = (job, name) => {
  const at = workflow.jobs[job].steps.findIndex((step) => step.name === name)

  assert.notEqual(at, -1, `${job} has no step "${name}"`)

  return at
}

test('the Mac jobs build the product commit and run the release tools of the workflow revision', () => {
  const [product, tools, ...rest] = checkouts('mac')

  assert.equal(product.with.ref, '${{ needs.fonte.outputs.sha }}')
  assert.equal(product.with.path, undefined)
  assert.equal(tools.with.ref, WORKFLOW_SHA)
  assert.equal(tools.with.path, '.ferramentas')
  assert.equal(tools.with['persist-credentials'], false)
  assert.deepEqual(rest, [])
  // The tools install from their own tree, so it carries every local package apps/desktop names.
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  const local = Object.values({ ...manifest.dependencies, ...manifest.devDependencies })
    .filter((spec) => /^(file|link):/u.test(spec))
    .map((spec) => spec.replace(/^(file|link):\.\.\/\.\.\//u, ''))

  assert.deepEqual(
    tools.with['sparse-checkout'].trim().split('\n').sort(),
    ['apps/desktop', ...local].sort(),
  )
  for (const step of workflow.jobs.mac.steps) {
    if (!/scripts\/mexerica\//u.test(step.run ?? '')) continue
    assert.equal(step.env?.FERRAMENTAS, TOOLS, `"${step.name}" names FERRAMENTAS`)
    for (const line of step.run.split('\n').filter((l) => /scripts\/mexerica\//u.test(l)))
      assert.match(
        line,
        /(\$FERRAMENTAS|process\.env\.FERRAMENTAS \+ ')\/scripts\/mexerica\//u,
        line,
      )
  }
})

test('the jobs after the build check out only the workflow revision, so no product code runs there', () => {
  for (const job of ['conferir', 'enviar']) {
    const [only, ...rest] = checkouts(job)

    assert.equal(only.with.ref, WORKFLOW_SHA, job)
    assert.equal(only.with.path, undefined, job)
    assert.deepEqual(rest, [], job)
  }
})

test('each DMG is notarized while the key is there, and checked before its feed and hashes are kept', () => {
  const order = [
    'Restore the notarization key',
    'Sign and notarize',
    'Check the release tools',
    'Notarize and staple the DMG',
    'Remove the notarization key',
    'Check signatures, notarization and rtc-host',
    'Keep the feed of this arch',
  ].map((name) => index('mac', name))

  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  )
  assert.equal(workflow.jobs.mac.steps[index('mac', 'Remove the notarization key')].if, 'always()')
  assert.match(
    workflow.jobs.mac.steps[index('mac', 'Sign and notarize')].run,
    /--config\.dmg\.sign=true/u,
  )
  assert.equal(workflow.jobs.mac.environment, 'desktop-assinatura')
  assert.equal(workflow.jobs.enviar.environment, 'desktop-stable')
  assert.deepEqual(workflow.jobs.conferir.needs, ['fonte', 'mac', 'windows', 'linux'])
})
