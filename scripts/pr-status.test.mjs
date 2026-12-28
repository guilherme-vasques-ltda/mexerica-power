import assert from 'node:assert/strict'
import test from 'node:test'

import { failureIn, summaryOf, textOf } from './mexerica/pr-status.mjs'

const run = (name, conclusion, status = 'COMPLETED') => ({
  __typename: 'CheckRun',
  name,
  status,
  conclusion,
  databaseId: name.length,
})
const pull = (checks, threads = [], more = false) => ({
  title: 'fix: a thing',
  state: 'OPEN',
  isDraft: false,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  reviewDecision: null,
  headRefOid: 'abc',
  baseRefName: 'main',
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: { contexts: { nodes: checks, pageInfo: { hasNextPage: more } } },
        },
      },
    ],
  },
  reviewThreads: { nodes: threads, pageInfo: { hasNextPage: false } },
})

test('is green only when a check passed and none failed or still runs', () => {
  const verdict = (...checks) => summaryOf(pull(checks)).verdict

  assert.equal(verdict(run('a', 'SUCCESS'), run('b', 'SKIPPED')), 'green')
  assert.equal(verdict(run('a', 'SUCCESS'), run('b', null, 'IN_PROGRESS')), 'running')
  assert.equal(verdict(run('a', 'FAILURE'), run('b', null, 'QUEUED')), 'failed')
  assert.equal(verdict(run('a', 'SKIPPED')), 'none')
  assert.equal(verdict(), 'none')
  assert.equal(verdict({ __typename: 'StatusContext', context: 'c', state: 'ERROR' }), 'failed')
  assert.equal(verdict({ __typename: 'StatusContext', context: 'c', state: 'PENDING' }), 'running')
})

test('a required check decides alone, and is awaited until it exists', () => {
  const verdict = (...checks) => summaryOf(pull(checks), 'ok').verdict

  assert.equal(verdict(run('ok', 'SUCCESS'), run('slow', null, 'IN_PROGRESS')), 'green')
  assert.equal(verdict(run('ok', 'SUCCESS'), run('informative', 'FAILURE')), 'green')
  assert.equal(verdict(run('ok', 'FAILURE'), run('slow', null, 'QUEUED')), 'failed')
  assert.equal(verdict(run('lint', 'SUCCESS')), 'running')
  assert.equal(verdict(), 'none')
})

test('a failure is not hidden by another check of the same name', () => {
  assert.equal(summaryOf(pull([run('a', 'FAILURE'), run('a', 'SUCCESS')])).verdict, 'failed')
})

test('a pull request without checks yet has no verdict', () => {
  const none = pull([])

  none.commits.nodes[0].commit.statusCheckRollup = null
  assert.equal(summaryOf(none).verdict, 'none')
})

const STAMP = '2026-12-24T10:00:00.0000000Z '
const logOf = (...lines) => lines.map((line) => STAMP + line).join('\n')

test('picks what went wrong out of a long log', () => {
  const noise = Array.from({ length: 500 }, (_, i) => `(pass) step ${i}`)

  assert.equal(
    failureIn(
      logOf(
        ...noise,
        '\u001B[31m(fail) adds two numbers [1.20ms]\u001B[0m',
        '✖ keeps the order (3.5ms)',
        '✖ keeps the order (3.6ms)',
        'src/a.ts(3,1): error TS2322: no',
        '/work/src/b.ts',
        '##[warning]  4:2  warning  meh  some/rule',
        '##[error]  5:2  error  bad  other/rule',
        '✖ 2 problems (1 error, 1 warning)',
        '##[error]desktop must succeed',
        '##[error]Process completed with exit code 1.',
        ...noise,
      ),
    ),
    [
      '(fail) adds two numbers',
      '✖ keeps the order',
      'src/a.ts(3,1): error TS2322: no',
      '/work/src/b.ts',
      '  5:2  error  bad  other/rule',
      'desktop must succeed',
    ].join('\n'),
  )
})

test('shows the end of a log that names no problem, and counts what it leaves out', () => {
  assert.equal(failureIn(logOf('one', '', 'two')), 'one\ntwo')
  const many = Array.from({ length: 30 }, (_, i) => `(fail) test ${i}`)

  assert.match(failureIn(logOf(...many)), /test 24\nand 5 more$/)
})

test('says what failed, which threads are open, and when the list was cut', () => {
  const thread = (isResolved, body) => ({
    isResolved,
    path: 'a.ts',
    line: 3,
    comments: { nodes: [{ author: { login: 'ana' }, body }] },
  })
  const answer = pull(
    [run('tests', 'FAILURE')],
    [thread(false, 'why\nthis?'), thread(true, 'done')],
    true,
  )
  const text = textOf(7, answer, summaryOf(answer), new Map([[5, 'one\ntwo']]))

  assert.match(text, /FAILED tests\n {4}one\n {4}two/)
  assert.match(text, /open review threads: 1\n {2}a\.ts:3 ana: why this\?/)
  assert.match(text, /not complete/)
})

test('a log, a title or a comment cannot command the terminal that shows it', () => {
  // Removing the colour in the middle once leaves a sequence that writes to the clipboard.
  const nested = '\u001B\u001B[0m]52;c;aGk=\u0007'
  const thread = {
    isResolved: false,
    path: 'a.ts',
    line: 3,
    comments: { nodes: [{ author: { login: 'ana' }, body: `why${nested}` }] },
  }
  const answer = { ...pull([run('tests', 'FAILURE')], [thread]), title: `fix\u009B2J${nested}` }
  const log = failureIn(logOf(`(fail) adds${nested}\tone`))
  const text = textOf(7, answer, summaryOf(answer), new Map([[5, log]]))

  assert.ok(log.includes('\u001B]52;c;'))
  assert.doesNotMatch(text, /[^\P{Cc}\t\n]/u)
  assert.match(text, /\n {4}\(fail\) adds\]52;c;aGk=\tone\n/)
})
