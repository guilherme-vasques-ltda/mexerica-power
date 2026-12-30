import assert from 'node:assert/strict'
import { before, beforeEach, mock, test } from 'node:test'

type Call = { file: string; args: string[]; stdin: string }

const calls: Call[] = []
let reply: { error: Error | null; stdout: string } = { error: null, stdout: '{}' }
let pullReply: typeof reply
let consent = true

let cli: typeof import('./github-cli.ts')

before(async () => {
  mock.module('node:child_process', {
    namedExports: {
      execFile: (
        file: string,
        args: string[],
        _opts: unknown,
        done: (error: Error | null, stdout: string) => void,
      ) => {
        const call: Call = { file, args, stdin: '' }
        const response = args.at(-2) === 'GET' && args.at(-1) === pullPath ? pullReply : reply

        calls.push(call)
        setImmediate(() => done(response.error, response.stdout))

        return {
          stdin: {
            end: (data: string) => {
              call.stdin = data
            },
          },
        }
      },
    },
  })
  mock.module('./shell-env.ts', { namedExports: { resolveShellEnv: async () => ({}) } })
  mock.module('./agent/cloud-cli-probe-core.ts', {
    namedExports: { findExecutable: async () => ({ path: '/opt/homebrew/bin/gh' }) },
  })
  mock.module('./consent.ts', { namedExports: { requireMainProcessConsent: async () => consent } })
  cli = await import('./github-cli.ts')
})

beforeEach(() => {
  calls.length = 0
  reply = { error: null, stdout: '{}' }
  pullReply = currentPull()
  consent = true
})

const sha = 'a'.repeat(40)
const pull = { owner: 'nuphos', repo: 'nuphos', number: 50, headSha: sha }
const pullPath = 'repos/nuphos/nuphos/pulls/50'
const sender = {} as Parameters<typeof cli.githubCliMerge>[0]

function currentPull(headSha = sha, fullName = 'nuphos/nuphos', number = pull.number) {
  return {
    error: null,
    stdout: JSON.stringify({
      number,
      head: { sha: headSha },
      base: { repo: { full_name: fullName } },
    }),
  }
}

test('comments go to github.com through the gh found on PATH, body on stdin', async () => {
  assert.deepEqual(await cli.githubCliComment(pull, 'looks good'), { ok: true })
  assert.equal(calls[0].file, '/opt/homebrew/bin/gh')
  assert.deepEqual(calls[0].args, [
    'api',
    '--hostname',
    'github.com',
    '--method',
    'POST',
    'repos/nuphos/nuphos/issues/50/comments',
    '--input',
    '-',
  ])
  assert.deepEqual(JSON.parse(calls[0].stdin), { body: 'looks good' })
})

test('a malformed pull reference never reaches gh', async () => {
  await assert.rejects(cli.githubCliComment({ ...pull, owner: '../x' }, 'hi'))
  await assert.rejects(cli.githubCliComment({ ...pull, repo: '..' }, 'hi'))
  await assert.rejects(cli.githubCliReview(pull, 'DISMISS' as never, 'hi'))
  await assert.rejects(cli.githubCliMerge(sender, { ...pull, headSha: 'HEAD' }, 'squash'))
  await assert.rejects(cli.githubCliMerge(sender, pull, 'fast-forward' as never))
  assert.equal(calls.length, 0)
})

test('GitHub explains a refused write; other failures get a fixed message', async () => {
  reply = { error: new Error('exit 1'), stdout: '{"message":"Pull Request is not mergeable"}' }
  assert.deepEqual(await cli.githubCliMerge(sender, pull, 'squash'), {
    ok: false,
    message: 'Pull Request is not mergeable',
  })
  reply = { error: new Error('exit 1'), stdout: 'not json' }
  assert.deepEqual(await cli.githubCliComment(pull, 'hi'), {
    ok: false,
    message: 'GitHub CLI request failed.',
  })
})

test('a merge pins the head SHA and does nothing without main-process consent', async () => {
  await cli.githubCliMerge(sender, pull, 'rebase')
  assert.deepEqual(calls[0].args.slice(-2), ['GET', pullPath])
  assert.deepEqual(JSON.parse(calls[1].stdin), { merge_method: 'rebase', sha })

  consent = false
  calls.length = 0
  assert.equal((await cli.githubCliMerge(sender, pull, 'rebase')).ok, false)
  assert.equal(calls.length, 0)
})

test('the viewer is null when gh is signed out', async () => {
  reply = { error: new Error('exit 4'), stdout: '' }
  assert.equal(await cli.githubCliViewer(), null)
  reply = { error: null, stdout: '{"login":"yuaanlin","avatar_url":"https://a"}' }
  assert.deepEqual(await cli.githubCliViewer(), { login: 'yuaanlin', avatarUrl: 'https://a' })
  assert.deepEqual(calls[1].args.slice(-2), ['GET', 'user'])
})

test('a review checks the current head and files against the version the reviewer saw', async () => {
  await cli.githubCliReview(pull, 'APPROVE', '')
  assert.deepEqual(calls[0].args.slice(-2), ['GET', pullPath])
  assert.deepEqual(calls[1].args.slice(-4, -2), ['POST', `${pullPath}/reviews`])
  assert.deepEqual(JSON.parse(calls[1].stdin), { event: 'APPROVE', commit_id: sha, body: '' })
})

test('a changed head stops approval, change requests and integration before any write', async () => {
  pullReply = currentPull('b'.repeat(40))
  const expected = {
    ok: false,
    code: 'head_changed',
    message: 'The pull request changed. Review the latest version before trying again.',
  }

  assert.deepEqual(await cli.githubCliReview(pull, 'APPROVE', ''), expected)
  assert.deepEqual(await cli.githubCliReview(pull, 'REQUEST_CHANGES', 'Please update.'), expected)
  assert.deepEqual(await cli.githubCliMerge(sender, pull, 'squash'), expected)
  assert.deepEqual(
    calls.map(({ args }) => args.slice(-2)),
    Array.from({ length: 3 }, () => ['GET', pullPath]),
  )
})

test('a version from another pull or an unreadable response does not permit a write', async () => {
  for (const response of [
    currentPull(sha, 'other/nuphos'),
    currentPull(sha, 'nuphos/nuphos', 51),
    currentPull('unknown'),
    { error: new Error('not readable'), stdout: '{}' },
  ]) {
    pullReply = response
    assert.deepEqual(await cli.githubCliReview(pull, 'APPROVE', ''), {
      ok: false,
      code: 'head_unverified',
      message: 'Could not verify the current version on GitHub.',
    })
  }
  assert.deepEqual(
    calls.map(({ args }) => args.slice(-2)),
    Array.from({ length: 4 }, () => ['GET', pullPath]),
  )
})
