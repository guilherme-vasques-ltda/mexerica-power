// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { observeAccess } from './access.mjs'
import { compareCoverage } from './coverage.mjs'
import {
  account,
  action,
  actions,
  afterAccess,
  afterSkill,
  beforeAccess,
  beforeSkill,
  capabilities,
  listing,
  policies,
  probes,
} from './fixtures.mjs'
import { proposeSkill, reviewSkill } from './skill.mjs'

test('complete account listings detect effect and schema changes without rewriting access', () => {
  const originalPolicies = structuredClone(policies)
  const initial = observeAccess(undefined, beforeAccess, policies)

  assert.equal(initial.status, 'established')
  assert.deepEqual(initial.changes, [])
  const compared = observeAccess(initial.baseline, afterAccess, policies)
  const changed = compared.changes.find(({ name }) => name === 'inspect_project')

  assert.deepEqual(changed.kinds, ['effects'])
  assert.deepEqual(changed.previousEffects, ['read'])
  assert.deepEqual(changed.currentEffects, ['edit'])
  assert.deepEqual(changed.affected, [
    { agent: 'sample-explicit', inherited: false, previouslyAllowed: true, currentlyAllowed: true },
    {
      agent: 'sample-inherited',
      inherited: true,
      previouslyAllowed: true,
      currentlyAllowed: false,
    },
  ])
  assert.deepEqual(
    compared.changes.map(({ kinds }) => kinds),
    [['effects'], ['added'], ['removed']],
  )
  assert.deepEqual(policies, originalPolicies)
  const updated = action('inspect_project', ['read'])

  updated.inputSchema.properties.required_field = { type: 'number' }
  assert.deepEqual(
    observeAccess(initial.baseline, listing(2, [action('old_list', ['read']), updated]), policies)
      .changes[0].kinds,
    ['schema'],
  )
})

test('an incomplete, reordered, stale or cross-account listing cannot replace the accepted comparison', () => {
  const { baseline } = observeAccess(undefined, beforeAccess, policies)
  const reordered = listing(2, [action('old_list', ['read']), action('inspect_project', ['read'])])

  assert.deepEqual(observeAccess(baseline, reordered, policies).changes, [])
  const incomplete = { ...afterAccess, pages: afterAccess.pages.slice(0, 1) }
  const wrongPage = structuredClone(afterAccess)

  wrongPage.pages[1].requestedPageToken = 'wrong-page'
  const cases = [
    [incomplete, 'incomplete'],
    [wrongPage, 'incomplete'],
    [{ ...afterAccess, account: 'other-sample-account' }, 'different_account'],
    [{ ...afterAccess, revision: 1 }, 'stale'],
    [listing(2, [action('same', ['read']), action('same', ['edit'])]), 'invalid_listing'],
    [listing(2, [action('same', ['read']), action('SAME', ['edit'])]), 'invalid_listing'],
  ]

  for (const [candidate, status] of cases) {
    const result = observeAccess(baseline, candidate, policies)

    assert.equal(result.status, status)
    assert.equal(result.baseline, baseline)
    assert.deepEqual(result.changes, [])
  }
})

test('a skill proposal previews added, changed and removed files without installing them', () => {
  const candidate = structuredClone(afterSkill)
  const proposal = proposeSkill(beforeSkill, candidate)

  candidate.files[0].text = 'An unreviewed change to the source copy.'
  assert.deepEqual(proposal.changes, [
    { path: 'SKILL.md', change: 'changed' },
    { path: 'old.md', change: 'removed' },
    { path: 'references/checklist.md', change: 'added' },
  ])
  const revision = proposal.reviewRevision

  assert.deepEqual(reviewSkill(beforeSkill, proposal, { revision, decision: 'reject' }), {
    status: 'rejected',
    current: beforeSkill,
  })
  const accepted = reviewSkill(beforeSkill, proposal, { revision, decision: 'approve' })

  assert.equal(accepted.status, 'approved')
  assert.deepEqual(accepted.preview, afterSkill)
  assert.equal(accepted.current.version, beforeSkill.version)
  assert.throws(() => proposeSkill(beforeSkill, { ...afterSkill, account: 'elsewhere' }))
  assert.throws(() =>
    proposeSkill(beforeSkill, {
      ...afterSkill,
      files: [...afterSkill.files, { path: '../escape.md', text: 'sample' }],
    }),
  )
})

test('skill approval fails if either the active base or the reviewed candidate changes', () => {
  const proposal = proposeSkill(beforeSkill, afterSkill)
  const decision = { revision: proposal.reviewRevision, decision: 'approve' }
  const changed = structuredClone(beforeSkill)

  changed.files[0].text = 'A concurrent edit.'
  assert.equal(reviewSkill(changed, proposal, decision).status, 'stale')
  proposal.candidate.files[0].text = 'An unreviewed change within the proposal.'
  assert.equal(reviewSkill(beforeSkill, proposal, decision).status, 'stale')
})

test('Figma compares file, selection and render separately using synthetic evidence', () => {
  const result = compareCoverage(actions, probes, {
    provider: 'figma',
    account,
    capabilities: capabilities.figma,
  })

  assert.deepEqual(
    result.map((row) => [row.capability, row.composio.status, row.official.status]),
    [
      ['read-file', 'fixture_completed', 'fixture_completed'],
      ['read-selection', 'not_declared', 'fixture_denied'],
      ['render-node', 'fixture_completed', 'fixture_incomplete'],
      ['edit-file', 'not_declared', 'declared_only'],
    ],
  )
  assert.ok(result.every(({ evidence }) => evidence === 'synthetic'))
})

test('Canva distinguishes a completed export from a pending job and isolates accounts', () => {
  const scope = {
    provider: 'canva',
    account,
    capabilities: ['find-designs', 'read-design', 'export-design'],
  }
  const [, , exported] = compareCoverage(actions, probes, scope)

  assert.equal(exported.composio.status, 'fixture_incomplete')
  assert.equal(exported.official.status, 'fixture_completed')
  const [, , elsewhere] = compareCoverage(actions, probes, { ...scope, account: 'other-account' })

  assert.equal(elsewhere.composio.status, 'declared_only')
  assert.equal(elsewhere.official.status, 'declared_only')
})
