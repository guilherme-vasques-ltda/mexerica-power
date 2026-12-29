import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'

import {
  desktopReceiptAttempt,
  desktopToolsApproval,
  PUBLICATION_ENV,
} from './desktop-feed-approval.mjs'

const repository = 'https://github.com/example/product'
const runUrl = `${repository}/actions/runs/`
const base = 'a'.repeat(40)
const head = 'b'.repeat(40)
const runId = '81'
const changed = '.github/workflows/mexerica-envio-desktop.yml'
const list = `/deployments?environment=${PUBLICATION_ENV}&task=deploy&per_page=50&page=1`
const deployment = (id, origin = 'github-actions') => ({
  id,
  sha: base,
  environment: PUBLICATION_ENV,
  performed_via_github_app: origin && { slug: origin },
})
const log = (run, job, state = 'in_progress') => ({ state, log_url: `${runUrl}${run}/job/${job}` })
const git = (args) => {
  if (args[0] === 'rev-list') return Buffer.from(`${head}\n${base}\n`)
  assert.ok(args.includes('.github/workflows/**'))
  assert.equal(args.includes('apps/desktop/src/**'), false)
  assert.deepEqual(args.slice(args.indexOf('--') - 2, args.indexOf('--')), [base, head])

  return Buffer.from(args.includes('--name-only') ? `${changed}\0` : 'the exact scoped patch')
}
const digest = createHash('sha256').update('the exact scoped patch').digest('hex')

test('a failed-job retry keeps the successful original receipt instead of minting another one', () => {
  assert.equal(desktopReceiptAttempt('receipt', '1'), '1')
  assert.equal(desktopReceiptAttempt('stage', '2', '1'), '1')
  assert.equal(desktopReceiptAttempt('publish', '3', '1'), '1')
  assert.throws(() => desktopReceiptAttempt('receipt', '2'), /first complete receipt/u)
  assert.throws(() => desktopReceiptAttempt('stage', '2', '2'), /first complete receipt/u)
  assert.throws(() => desktopReceiptAttempt('publish', '3'), /first complete receipt/u)
})

function history() {
  const entries = {
    [list]: [deployment(4), deployment(3, 'other-app'), deployment(2), deployment(1)],
    '/deployments/4/statuses?per_page=100': [log(runId, 91)],
    '/deployments/2/statuses?per_page=100': [log(80, 90, 'waiting')],
    '/deployments/1/statuses?per_page=100': [log(79, 89, 'failure'), log(79, 89)],
    '/actions/jobs/89': {
      head_sha: base,
      name: 'Sign and publish the approved Desktop update',
      run_id: 79,
      run_attempt: 1,
    },
    '/actions/runs/79': {
      path: changed,
      event: 'workflow_dispatch',
      head_sha: base,
      head_branch: 'main',
    },
    '/actions/runs/79/approvals': [
      { state: 'rejected', environments: [{ name: PUBLICATION_ENV }] },
      { state: 'approved', environments: [{ name: PUBLICATION_ENV }] },
    ],
  }
  const get = async (path) => {
    assert.ok(Object.hasOwn(entries, path), path)

    return entries[path]
  }

  return { entries, input: { runId, head, runUrl, get, git } }
}

test('approval comparison uses the last protected run, including an approved failed run', async () => {
  const { input } = history()

  assert.deepEqual(await desktopToolsApproval(input), {
    sha: base,
    run: '79',
    digest,
    files: [changed],
  })
  await assert.rejects(
    desktopToolsApproval({ ...input, bootstrap: head }),
    /differs from the last approved/u,
  )
})

test('a run dispatched by another app counts, and only with its recorded approval', async () => {
  const { entries, input } = history()

  entries[list] = [deployment(4, null), deployment(1, null)]
  assert.equal((await desktopToolsApproval(input)).run, '79')
  entries['/actions/runs/79/approvals'] = [
    { state: 'rejected', environments: [{ name: PUBLICATION_ENV }] },
    { state: 'approved', environments: [{ name: 'desktop-assinatura' }] },
  ]
  await assert.rejects(desktopToolsApproval(input), /no recorded approval/u)
  entries['/deployments/1/statuses?per_page=100'] = [{ state: 'success', log_url: '' }]
  await assert.rejects(desktopToolsApproval(input), /Cannot identify/u)
})

test('a first publication needs a full, explicit, first-parent comparison point', async () => {
  const input = { ...history().input, get: async () => [] }

  await assert.rejects(desktopToolsApproval(input), /first publication needs/u)
  assert.deepEqual(await desktopToolsApproval({ ...input, bootstrap: base }), {
    sha: base,
    run: 'bootstrap',
    digest,
    files: [changed],
  })
  await assert.rejects(
    desktopToolsApproval({ ...input, bootstrap: 'c'.repeat(40) }),
    /not in the first-parent history/u,
  )
})

test('an approval with mismatched provenance fails closed instead of choosing a baseline', async () => {
  const { entries, input } = history()

  entries['/actions/jobs/89'].head_sha = head
  await assert.rejects(desktopToolsApproval(input), /unexpected provenance/u)
})

test('an unrelated workflow approved in the protected environment stops the release', async () => {
  const { entries, input } = history()

  entries['/actions/runs/79'].path = '.github/workflows/another.yml'
  await assert.rejects(desktopToolsApproval(input), /Another workflow used/u)
})

test('a separately approved rollback stays out of the baseline and real retries count', async () => {
  const { entries, input } = history()

  entries['/actions/runs/79'].path = '.github/workflows/mexerica-voltar-feed-desktop.yml'
  entries['/actions/jobs/89'].name = 'Restore the approved Desktop rollback'
  assert.equal((await desktopToolsApproval({ ...input, bootstrap: base })).run, 'bootstrap')
  entries['/actions/runs/79'].path = changed
  entries['/actions/jobs/89'].name = 'Sign and publish the approved Desktop update'
  entries['/actions/jobs/89'].run_attempt = 2
  assert.equal((await desktopToolsApproval(input)).run, '79')
  entries['/deployments/4/statuses?per_page=100'] = [log(runId, 91, 'waiting')]
  assert.equal(
    (await desktopToolsApproval({ ...input, runId: '79', bootstrap: base })).run,
    'bootstrap',
  )
  entries['/actions/jobs/89'].run_attempt = 0
  await assert.rejects(desktopToolsApproval(input), /unexpected provenance/u)
})
