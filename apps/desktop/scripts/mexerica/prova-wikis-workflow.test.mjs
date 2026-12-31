import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import yaml from 'js-yaml'

const source = readFileSync(
  new URL('../../../../.github/workflows/mexerica-prova-wikis-windows.yml', import.meta.url),
  'utf8',
)
const workflow = yaml.load(source)
const jobs = Object.values(workflow.jobs)
const steps = jobs.flatMap((job) => job.steps)

test('the Wikis proof is dispatched by hand from main, only reads and uses no secret', () => {
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch'])
  assert.deepEqual(workflow.permissions, {})
  for (const job of jobs) {
    assert.match(job.if, /github\.ref == 'refs\/heads\/main'/u)
    assert.ok(Object.values(job.permissions).every((access) => access === 'read'))
    assert.equal(job.environment, undefined)
  }
  assert.doesNotMatch(source, /\bsecrets\b/u)
})

test('the version reaches the scripts as a variable and every action is pinned', () => {
  for (const step of steps) {
    assert.doesNotMatch(step.run ?? '', /\$\{\{/u)
    if (step.uses) assert.match(step.uses, /@[0-9a-f]{40}$/u)
    if (step.uses?.startsWith('actions/checkout@'))
      assert.equal(step.with['persist-credentials'], false)
  }
})

test('what is downloaded is checked before it runs', () => {
  for (const [download, run] of [
    ['--output "$RUNNER_TEMP/cloudflared"', 'chmod +x "$RUNNER_TEMP/cloudflared"'],
    ['Mexerica-$VERSAO-x64.exe" SHA256SUMS.txt; do', '$inst = Start-Process'],
  ]) {
    const [from, to] = [source.indexOf(download), source.indexOf(run)]

    assert.ok(from !== -1 && from < to)
    assert.match(source.slice(from, to), /sha256sum --check --strict/u)
  }
})

test('the address of the test server never leaves in the open', () => {
  const uploads = Object.entries(workflow.jobs).flatMap(([job, { steps: own }]) =>
    own
      .filter((step) => step.uses?.startsWith('actions/upload-artifact@'))
      .map((step) => `${job}: ${step.with.path}`),
  )

  assert.deepEqual(uploads, [
    'servidor: ${{ runner.temp }}/endereco.bin',
    'windows: chave/publica.pem',
    'windows: prova/telas',
  ])
  assert.match(source, /printf '%s' "\$endereco" \| openssl pkeyutl -encrypt/u)
  assert.doesNotMatch(
    source,
    /(?:echo|tee|cat) [^\n]*(?:tunel\.log|\$endereco)[^\n]*GITHUB_STEP_SUMMARY/u,
  )
})

test('no cache is shared with the other workflows', () => {
  for (const { uses, with: options } of steps) {
    if (uses?.startsWith('oven-sh/setup-bun@')) assert.equal(options?.['no-cache'], true)
    if (uses?.startsWith('actions/setup-node@'))
      assert.equal(options?.['package-manager-cache'], false)
    assert.doesNotMatch(uses ?? '', /^actions\/cache/u)
  }
})
