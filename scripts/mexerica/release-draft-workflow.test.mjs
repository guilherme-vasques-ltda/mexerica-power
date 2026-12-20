import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const workflow = readFileSync(
  new URL('../../.github/workflows/mexerica-release-rascunho.yml', import.meta.url),
  'utf8',
)
const job = (name) => {
  const header = `\n  ${name}:\n`

  return workflow.slice(workflow.indexOf(header) + header.length).split(/\n {2}\w+:\n/u)[0]
}

test('runs only by hand, from main of this repository', () => {
  const on = workflow.slice(workflow.indexOf('\non:\n'), workflow.indexOf('\nconcurrency:'))

  assert.deepEqual(on.match(/^ {2}[a-z_]+:/gmu), ['  workflow_dispatch:'])
  assert.match(
    job('draft'),
    /if: github\.repository == 'guilherme-vasques-ltda\/mexerica-power' && github\.ref == 'refs\/heads\/main'/u,
  )
  assert.match(job('docs'), /needs: draft/u)
})

test('starts with no permissions and grants each job only what it uses', () => {
  assert.match(workflow, /^permissions: \{\}$/mu)
  assert.match(job('draft'), /permissions:\n {6}contents: write\n/u)
  assert.match(job('docs'), /permissions:\n {6}contents: read\n/u)
  assert.match(job('docs'), /environment: mexerica-docs-changelog/u)
  assert.match(job('docs'), /repositories: docs\n/u)
})

test('pins every action to a full commit SHA and keeps credentials out of checkouts', () => {
  const uses = workflow.match(/uses: \S+/gu)

  assert.ok(uses.length > 0)
  for (const use of uses) assert.match(use, /@[0-9a-f]{40}$/u)
  const checkouts = workflow.match(/actions\/checkout@/gu).length

  assert.equal(workflow.match(/persist-credentials: false/gu).length, checkouts)
})

test('only ever creates or edits a draft and never pushes a tag', () => {
  assert.match(workflow, /gh release create "\$tag" [^\n]*--draft/u)
  assert.doesNotMatch(workflow, /draft=false|-F draft|--latest|git push|git tag|gh release upload/u)
  assert.match(workflow, /is already published; edit it by hand/u)
})

test('passes the docs token only to the steps that call the docs API', () => {
  const docs = job('docs')
  const steps = docs.split('\n      - ').slice(1)
  const withToken = steps.filter((step) => step.includes('steps.app.outputs.token'))

  assert.equal(withToken.length, 2)
  for (const step of withToken) assert.doesNotMatch(step, /node /u)
})
