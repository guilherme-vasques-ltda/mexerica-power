// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { t3Status } from './mcp-t3-status'

import type { Remote, Target } from './adapter'

const projectId = 'calendar'
const threadId = 'thread-1'
const target: Target = { provider: 't3', project: projectId }
const first: Remote = { id: threadId, runId: 'run-1', status: 'running' }
const second: Remote = { ...first, runId: 'run-2' }
const review = 'https://github.com/example/calendar/pull/42'
const linkedPullRequest = { projectId, repository: 'example/calendar', number: 42, url: review }
const delivered = {
  type: 'assistant_message',
  text: 'Fixed the calendar',
  runId: first.runId,
  sourceThreadId: threadId,
}
const detail = {
  threadId,
  projectId,
  status: 'completed',
  latestRunId: first.runId,
  activeRunId: null,
  runCount: 1,
  linkedPullRequest,
  pendingRequestCount: 0,
}
const completed = { runId: first.runId, status: 'completed' }
const original = { thread: detail, recentRuns: [completed], items: [delivered] }

const status = (response: unknown, remote: Remote, includeResult = true, token = 'token-test') =>
  t3Status(response, target, remote, token, includeResult)

describe('T3 tracks the requested run', () => {
  test('a queued follow-up cannot inherit an earlier completion or result', () => {
    const response = {
      thread: {
        ...detail,
        status: 'running',
        activeRunId: first.runId,
        latestRunId: second.runId,
        runCount: 2,
        pendingRequestCount: 1,
      },
      recentRuns: [
        { runId: second.runId, status: 'queued' },
        { runId: first.runId, status: 'waiting' },
      ],
      items: [delivered],
    }

    expect(status(response, second)).toEqual({ ...second, remoteQueued: true })
    expect(status(response, first)).toMatchObject({
      id: threadId,
      runId: first.runId,
      status: 'waiting',
    })
    expect(
      status({ ...response, thread: { ...response.thread, activeRunId: null } }, second),
    ).toEqual({ ...second, remoteQueued: true })
  })

  test('a later run cannot change the tracked run or make its approval pending', () => {
    const response = {
      thread: {
        ...detail,
        status: 'waiting',
        latestRunId: second.runId,
        activeRunId: second.runId,
        pendingRequestCount: 1,
        runCount: 2,
      },
      recentRuns: [{ runId: second.runId, status: 'running' }, completed],
      items: [
        { ...delivered, text: 'new request awaiting approval', runId: second.runId },
        delivered,
        { ...delivered, text: 'another thread', sourceThreadId: 'other' },
        { ...delivered, text: 'unidentified history', runId: undefined },
      ],
    }

    expect(status(response, first)).toMatchObject({
      id: threadId,
      runId: first.runId,
      status: 'completed',
      summary: delivered.text,
    })
    expect(status(response, first).pr).toBeUndefined()
  })

  test('a missing run keeps its own id, even when the latest has finished', () => {
    expect(status(original, second)).toEqual({ ...second, status: 'unknown' })
    expect(status({ thread: { ...detail, runCount: 2 }, items: [delivered] }, second)).toEqual({
      ...second,
      status: 'unknown',
    })
  })

  test('reads status when an older service only reports the matching latest run', () => {
    const response = {
      thread: { ...detail, runCount: undefined },
      items: [{ ...delivered, runId: undefined }],
    }

    expect(status(response, first).status).toBe('completed')
    expect(status(response, first).summary).toBe('')
    expect(status(response, first).pr).toBeUndefined()
  })

  test('rejects a response from another thread or project', () => {
    for (const patch of [{ threadId: 'other' }, { projectId: 'other' }]) {
      expect(() => status({ ...original, thread: { ...detail, ...patch } }, first)).toThrow(
        'MCP thread mismatch',
      )
    }
  })
})

describe('T3 review link', () => {
  test('returns the linked review only with result approval and completion', () => {
    expect(status(original, first).pr).toBe(review)
    expect(status(original, first, false)).toEqual({ ...first, status: 'completed' })
    expect(
      status({ ...original, recentRuns: [{ ...completed, status: 'running' }] }, first).pr,
    ).toBeUndefined()
  })

  test('checks the provider metadata and URL without discarding progress', () => {
    for (const patch of [
      { projectId: 'other' },
      { repository: 'example/other' },
      { number: 41 },
      { url: `${review}?key=anything` },
      { url: review.replace('github.com', 'github.com.example.invalid') },
      { url: review.replace('github.com', 'user@github.com') },
      { url: review.replace('https:', 'http:') },
      { url: null },
    ]) {
      const result = status(
        {
          ...original,
          thread: { ...detail, linkedPullRequest: { ...linkedPullRequest, ...patch } },
        },
        first,
      )

      expect(result.status).toBe('completed')
      expect(result.pr).toBeUndefined()
    }
  })

  test('a multi-run thread needs its linked review in the requested run alone', () => {
    const response = {
      thread: { ...detail, latestRunId: second.runId, runCount: 2 },
      recentRuns: [{ runId: second.runId, status: 'completed' }, completed],
      items: [
        { ...delivered, text: `[First](${review})` },
        { ...delivered, text: `Different link ${review}5`, runId: second.runId },
      ],
    }

    expect(status(response, first).pr).toBe(review)
    expect(status(response, second).pr).toBeUndefined()
    expect(status(response, first, true, 'calendar').pr).toBeUndefined()
  })
})
