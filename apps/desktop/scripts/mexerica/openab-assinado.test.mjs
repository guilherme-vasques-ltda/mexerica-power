import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { artifactName, conferir } from './openab-assinado.mjs'

const REPO = 'dona/app'
const COMMIT = 'c'.repeat(40)
const BUILT_AT = 'b'.repeat(40)
const SOURCES = ['1'.repeat(40), '2'.repeat(40)]
const BYTES = Buffer.from('openab')
const sha256 = createHash('sha256').update(BYTES).digest('hex')
const main = { head_branch: 'main', repository_id: 1, head_repository_id: 1 }
const signed = (over = {}) => ({
  verificationResult: {
    statement: {
      subject: [
        { name: over.name ?? 'openab-darwin-arm64', digest: { sha256: over.sha ?? sha256 } },
      ],
    },
    signature: { certificate: { sourceRepositoryDigest: over.commit ?? BUILT_AT } },
  },
})

let dir
let calls
let warnings

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'openab-test-'))
  calls = []
  warnings = []
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Answers what GitHub, git and unzip would; `sources` is what each commit holds. */
function check({
  artifacts = [{ id: 7, workflow_run: main }],
  results = [signed()],
  sources = {},
  fail,
} = {}) {
  const run = (name, args) => {
    calls.push([name, ...args])
    if (fail?.(name, args)) throw new Error('refused')
    if (name === 'git') {
      const [commit, path] = args.at(-1).split(':')

      return `${(sources[commit] ?? SOURCES)[path === 'apps/runtime/openab' ? 0 : 1]}\n`
    }
    if (name === 'unzip') return BYTES
    if (args[0] === 'attestation') return JSON.stringify(results)

    return args[1].endsWith('/zip') ? Buffer.from('zip') : JSON.stringify({ artifacts })
  }

  return conferir({
    repo: REPO,
    commit: COMMIT,
    dir,
    targets: ['darwin-arm64'],
    run,
    warn: (text) => warnings.push(text),
  })
}
const kept = () => existsSync(join(dir, 'openab-darwin-arm64'))

test('passes on a binary signed on main for this target and source', () => {
  assert.deepEqual(check(), { 'darwin-arm64': sha256 })
  assert.deepEqual(readFileSync(join(dir, 'openab-darwin-arm64')), BYTES)
  const verify = calls.find((call) => call[1] === 'attestation').join(' ')

  assert.match(verify, /--repo dona\/app /u)
  assert.match(verify, /--signer-workflow dona\/app\/\.github\/workflows\/mexerica-openab\.yml /u)
  assert.match(verify, /--source-ref refs\/heads\/main /u)
  assert.match(verify, /--deny-self-hosted-runners /u)
})

test('leaves out a binary whose signature does not verify', () => {
  assert.deepEqual(check({ fail: (_name, args) => args[0] === 'attestation' }), {})
  assert.equal(kept(), false)
  assert.equal(warnings.length, 1)
})

test('leaves out a signature about another target, other bytes or another source', () => {
  for (const [why, over, sources] of [
    ['target', { name: 'openab-darwin-x64' }],
    ['bytes', { sha: 'f'.repeat(64) }],
    ['openab source', {}, { [BUILT_AT]: ['3'.repeat(40), SOURCES[1]] }],
    ['prepare.mjs', {}, { [BUILT_AT]: [SOURCES[0], '3'.repeat(40)] }],
    ['commit', { commit: '--help' }],
  ]) {
    assert.deepEqual(check({ results: [signed(over)], sources }), {}, why)
    assert.equal(kept(), false, why)
  }
})

test('does not download what a branch, a fork or an expired run left under the name', () => {
  assert.deepEqual(
    check({
      artifacts: [
        { id: 1, workflow_run: { ...main, head_branch: 'x' } },
        { id: 2, workflow_run: { ...main, head_repository_id: 9 } },
        { id: 3, expired: true, workflow_run: main },
      ],
    }),
    {},
  )
  assert.equal(calls.filter((call) => call.at(-1).endsWith('/zip')).length, 0)
})

test('tries an older artifact when the newest does not verify', () => {
  let tries = 0

  assert.deepEqual(
    check({
      artifacts: [
        { id: 7, workflow_run: main },
        { id: 8, workflow_run: main },
      ],
      fail: (_name, args) => args[0] === 'attestation' && ++tries === 1,
    }),
    { 'darwin-arm64': sha256 },
  )
  assert.match(warnings[0], /artifact 8 /u)
})

test('GitHub failing means compiling, not a failed release', () => {
  assert.deepEqual(check({ fail: (name) => name === 'gh' }), {})
  assert.equal(warnings.length, 1)
})

test('the artifact name changes with the target and with each source', () => {
  const names = [
    artifactName('darwin-arm64', SOURCES),
    artifactName('darwin-x64', SOURCES),
    artifactName('darwin-arm64', ['3'.repeat(40), SOURCES[1]]),
    artifactName('darwin-arm64', [SOURCES[0], '3'.repeat(40)]),
  ]

  assert.equal(new Set(names).size, 4)
})

test('refuses a commit or a target that is not one', () => {
  const never = () => assert.fail('ran a command')

  assert.throws(() => conferir({ repo: REPO, commit: 'main', dir, targets: [], run: never }))
  assert.throws(() => conferir({ repo: REPO, commit: COMMIT, dir, targets: ['../x'], run: never }))
})
