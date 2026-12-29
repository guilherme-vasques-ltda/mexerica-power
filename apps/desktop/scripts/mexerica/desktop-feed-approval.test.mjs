import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { desktopReceiptAttempt, desktopToolsApproval } from './desktop-feed-approval.mjs'

const base = 'a'.repeat(40)
const head = 'b'.repeat(40)
const runId = '81'
const changed = '.github/workflows/mexerica-envio-desktop.yml'
const NAME = 'Sign and publish the approved Desktop update'
const list = (page = 1) =>
  `/actions/workflows/mexerica-envio-desktop.yml/runs?event=workflow_dispatch&branch=main&per_page=100&page=${page}`
const jobs = (run) => `/actions/runs/${run}/jobs?filter=all&per_page=100&page=1`
const app = 'c'.repeat(40)
const release = (id, sha = base) => ({
  id,
  display_title: `Desktop ${app}`,
  path: changed,
  event: 'workflow_dispatch',
  head_branch: 'main',
  head_sha: sha,
})
const job = (run, attempt, ran = true, sha = base) => ({
  name: NAME,
  run_id: run,
  run_attempt: attempt,
  head_sha: sha,
  runner_id: ran ? 7 : 0,
})
const git = (args) => {
  if (args[0] === 'rev-list') return Buffer.from(`${head}\n${base}\n`)
  assert.ok(args.includes('.github/workflows/**'))
  assert.equal(args.includes('apps/desktop/src/**'), false)
  if (args[0] === 'log') assert.equal(args.at(args.indexOf('--') - 1), `${base}..${head}`)
  else assert.deepEqual(args.slice(args.indexOf('--') - 2, args.indexOf('--')), [base, head])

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

function history(runs = { 79: [job(79, 1)] }) {
  const ids = Object.keys(runs).map(Number)
  const entries = {
    [list()]: {
      workflow_runs: [release(Number(runId)), ...ids.toReversed().map((id) => release(id))],
    },
    ...Object.fromEntries(ids.map((id) => [jobs(id), { jobs: runs[id] }])),
  }
  const get = async (path) => {
    assert.ok(Object.hasOwn(entries, path), path)

    return entries[path]
  }

  return { entries, input: { runId, head, get, git } }
}

test('approval comparison uses the last protected run, including an approved failed run', async () => {
  const { input } = history()

  assert.deepEqual(await desktopToolsApproval(input), {
    sha: base,
    run: '79',
    source: app,
    digest,
    files: [changed],
    undone: [],
  })
  await assert.rejects(
    desktopToolsApproval({ ...input, bootstrap: head }),
    /differs from the last approved/u,
  )
})

test('a release whose title names no commit is compared from the first known version', async () => {
  const { entries, input } = history()

  entries[list()].workflow_runs[1].display_title = 'Mexerica envio Desktop'
  assert.match((await desktopToolsApproval(input)).source, /^abd5cbe2/u)
})

test('a refused job is not an approval, and neither are the other jobs of a release', async () => {
  const { input } = history({
    79: [job(79, 1)],
    80: [job(80, 1, false), { ...job(80, 1), name: 'Assemble and check the release folder' }],
  })

  assert.equal((await desktopToolsApproval(input)).run, '79')
})

test('retrying an older release does not hide a change undone after the newer one', async () => {
  const newer = 'd'.repeat(40)
  const { entries, input } = history({
    78: [job(78, 1), job(78, 2)],
    79: [job(79, 1, true, newer)],
  })

  entries[list()].workflow_runs[1] = release(79, newer)
  const compared = []
  const compare = (args) => {
    if (args[0] === 'rev-list') return Buffer.from(`${head}\n${newer}\n${base}\n`)
    if (args[0] === 'log') assert.equal(args.at(args.indexOf('--') - 1), `${newer}..${head}`)
    else compared.push(args.at(args.indexOf('--') - 2))

    return Buffer.from('')
  }

  assert.equal((await desktopToolsApproval({ ...input, git: compare })).sha, newer)
  assert.deepEqual([...new Set(compared)], [newer])
})

test('refusing the retry of an approved failed release keeps it as the baseline', async () => {
  const { input } = history({ 79: [job(79, 2, false), job(79, 1)] })

  assert.equal((await desktopToolsApproval(input)).run, '79')
})

test('a workflow merged and removed since the last approval still shows in the receipt', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'desktop-approval-'))

  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  const run = (args) => execFileSync('git', args, { cwd })
  const commit = (...args) =>
    run([
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ])
  const file = '.github/workflows/temporary.yml'

  run(['init', '-q', '-b', 'main'])
  mkdirSync(join(cwd, '.github/workflows'), { recursive: true })
  writeFileSync(join(cwd, changed), 'first\n')
  run(['add', '.'])
  commit('commit', '-qm', 'base')
  const sha = run(['rev-parse', 'HEAD']).toString().trim()

  run(['switch', '-qc', 'side'])
  writeFileSync(join(cwd, file), 'temporary\n')
  run(['add', '.'])
  commit('commit', '-qm', 'add')
  run(['switch', '-q', 'main'])
  commit('merge', '-q', '--no-ff', '-m', 'merge', 'side')
  run(['rm', '-q', file])
  writeFileSync(join(cwd, changed), 'second\n')
  commit('commit', '-qam', 'remove')
  const approval = await desktopToolsApproval({
    ...history().input,
    get: async () => ({ workflow_runs: [] }),
    bootstrap: sha,
    head: run(['rev-parse', 'HEAD']).toString().trim(),
    git: run,
  })

  assert.deepEqual(approval.files, [changed])
  assert.deepEqual(approval.undone, [file])
})

test('the baseline is found past the first page of releases', async () => {
  const { entries, input } = history()
  const older = entries[list()].workflow_runs[1]

  entries[list()] = { workflow_runs: Array.from({ length: 100 }, (_, i) => release(200 + i)) }
  for (const { id } of entries[list()].workflow_runs) entries[jobs(id)] = { jobs: [] }
  entries[list(2)] = { workflow_runs: [older] }
  assert.equal((await desktopToolsApproval(input)).run, '79')
})

test('a first publication needs a full, explicit, first-parent comparison point', async () => {
  const input = { ...history().input, get: async () => ({ workflow_runs: [] }) }

  await assert.rejects(desktopToolsApproval(input), /first publication needs/u)
  assert.deepEqual(await desktopToolsApproval({ ...input, bootstrap: base }), {
    sha: base,
    run: 'bootstrap',
    source: 'abd5cbe2f0132ba83b02309ebf96a888aec5ee61',
    digest,
    files: [changed],
    undone: [],
  })
  await assert.rejects(
    desktopToolsApproval({ ...input, bootstrap: 'c'.repeat(40) }),
    /not in the first-parent history/u,
  )
})

test('an approval with mismatched provenance fails closed instead of choosing a baseline', async () => {
  for (const change of [{ head_sha: head }, { run_id: 70 }]) {
    const { entries, input } = history()

    Object.assign(entries[jobs(79)].jobs[0], change)
    await assert.rejects(desktopToolsApproval(input), /unexpected provenance/u)
  }
  for (const change of [{ path: '.github/workflows/another.yml' }, { head_branch: 'other' }]) {
    const { entries, input } = history()

    Object.assign(entries[list()].workflow_runs[1], change)
    await assert.rejects(desktopToolsApproval(input), /unexpected provenance/u)
  }
})
