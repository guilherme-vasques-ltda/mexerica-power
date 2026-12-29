import { expect, test } from 'bun:test'

import { resolveReview } from '@/mexerica/github/review-blockers'

import { pullHealth, settledCi } from './github-pull-health'

const clean = { checkConclusions: ['success', 'skipped', null], reviews: [] }

test('an open PR with passing or running checks and no objections is not blocked', () => {
  expect(pullHealth(clean)).toBeNull()
  expect(pullHealth({ ...clean, statusState: 'success', mergeableState: 'clean' })).toBeNull()
  // GitHub is still computing mergeability.
  expect(pullHealth({ ...clean, mergeableState: 'unknown' })).toBeNull()
})

test('a failed check run or commit status makes it red', () => {
  for (const conclusion of ['failure', 'timed_out', 'cancelled', 'action_required'])
    expect(pullHealth({ ...clean, checkConclusions: ['success', conclusion] })).toBe(
      'checks_failed',
    )
  expect(pullHealth({ ...clean, statusState: 'error' })).toBe('checks_failed')
  // Failing checks outrank a conflict or requested changes.
  expect(
    pullHealth({
      ...clean,
      checkConclusions: ['failure'],
      mergeableState: 'dirty',
      reviews: [{ user: 'ana', state: 'CHANGES_REQUESTED' }],
    }),
  ).toBe('checks_failed')
})

test("a reviewer's latest decision counts: requested changes stay until approved or dismissed", () => {
  expect(pullHealth({ ...clean, reviews: [{ user: 'ana', state: 'CHANGES_REQUESTED' }] })).toBe(
    'changes_requested',
  )
  expect(
    pullHealth({
      ...clean,
      reviews: [
        { user: 'ana', state: 'CHANGES_REQUESTED' },
        { user: 'ana', state: 'COMMENTED' },
      ],
    }),
  ).toBe('changes_requested')
  expect(
    pullHealth({
      ...clean,
      reviews: [
        { user: 'ana', state: 'CHANGES_REQUESTED' },
        { user: 'ana', state: 'APPROVED' },
      ],
    }),
  ).toBeNull()
  expect(
    pullHealth({
      ...clean,
      reviews: [
        { user: 'ana', state: 'CHANGES_REQUESTED' },
        { user: 'ana', state: 'DISMISSED' },
      ],
    }),
  ).toBeNull()
})

test('a merge conflict makes it yellow', () => {
  expect(pullHealth({ ...clean, mergeableState: 'dirty' })).toBe('conflict')
})

const run = (id: number, status: string, conclusion: string | null) => ({
  id,
  name: `job-${String(id)}`,
  status,
  conclusion,
})

test('CI settles only when no run is unfinished and no status is pending', () => {
  const sha = 'a'.repeat(40)

  expect(settledCi(sha, [], [])).toBeNull()
  expect(
    settledCi(sha, [run(1, 'completed', 'skipped'), run(2, 'completed', 'neutral')], []),
  ).toBeNull()
  expect(
    settledCi(sha, [run(1, 'completed', 'skipped')], [{ id: 5, context: 'ci', state: 'success' }]),
  ).toMatchObject({ summary: 'GitHub CI finished on aaaaaaa: passed.' })
  expect(settledCi(sha, [run(1, 'completed', 'success'), run(2, 'queued', null)], [])).toBeNull()
  expect(
    settledCi(sha, [run(1, 'completed', 'success')], [{ id: 5, context: 'ci', state: 'pending' }]),
  ).toBeNull()
  expect(
    settledCi(
      sha,
      [run(2, 'completed', 'failure'), run(1, 'completed', 'skipped')],
      [{ id: 5, context: 'council', state: 'error' }],
    ),
  ).toMatchObject({ summary: 'GitHub CI finished on aaaaaaa: failed (job-2, council).' })
})

test('a newer job with the same name cannot hide another pending or failing run', () => {
  const sha = 'a'.repeat(40)
  const first = { ...run(1, 'in_progress', null), name: 'test', app: { id: 15368 } }
  const newer = { ...first, id: 2, status: 'completed', conclusion: 'success' }

  expect(settledCi(sha, [first, newer], [])).toBeNull()
  for (const conclusion of ['failure', 'cancelled'])
    expect(
      settledCi(sha, [{ ...first, status: 'completed', conclusion }, newer], []),
    ).toMatchObject({
      summary: 'GitHub CI finished on aaaaaaa: failed (test).',
    })

  // When GitHub's latest view only returns the replacement, that is the whole result.
  expect(settledCi(sha, [newer], [])).toMatchObject({
    summary: 'GitHub CI finished on aaaaaaa: passed.',
  })
})

test('CI identity covers the head and each result, regardless of order', () => {
  const sha = 'a'.repeat(40)
  const first = run(1, 'completed', 'success')
  const second = run(2, 'completed', 'success')
  const id = settledCi(sha, [first, second], [])?.id

  expect(id).toBeDefined()
  expect(settledCi(sha, [second, first], [])?.id).toBe(id)
  expect(settledCi(sha, [second], [])?.id).not.toBe(id)
  expect(settledCi(sha, [first, { ...second, conclusion: 'failure' }], [])?.id).not.toBe(id)
  expect(settledCi('b'.repeat(40), [first, second], [])?.id).not.toBe(id)
})

test('partial reads retain only unresolved blockers from the same version', () => {
  const previous = {
    sha: 'old',
    observedAt: '2026-12-28T12:00:00Z',
    blockers: ['checks_failed', 'changes_requested'] as const,
  }
  const stored = { ...previous, blockers: [...previous.blockers] }
  const later = {
    sha: 'old',
    observedAt: '2026-12-28T12:00:01Z',
    blockers: [],
    unchecked: ['checks_failed'] as 'checks_failed'[],
  }

  expect(resolveReview(later, stored).blockers).toEqual(['checks_failed'])
  expect(resolveReview({ ...later, sha: 'new' }, stored).blockers).toEqual([])
  expect(resolveReview({ ...later, observedAt: '2026-12-28T11:59:59Z' }, stored)).toEqual(stored)
})
