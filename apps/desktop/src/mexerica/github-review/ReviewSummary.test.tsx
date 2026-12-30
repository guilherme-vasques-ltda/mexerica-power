// Copyright Guilherme Vasques Ltda. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { act } from 'react'

import { atlasError } from '../../api/errors.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { renderUi } from '../project-workspaces/ui-test-fixtures.tsx'

import { githubReviewEnabled } from './preference.ts'

import type { GithubInstallation, GithubPRDetail, GithubRepository } from '../../types'

const baseSha = 'a'.repeat(40)
const headSha = 'b'.repeat(40)
const nextBase = 'c'.repeat(40)
const nextHead = 'd'.repeat(40)
const installation: GithubInstallation = {
  id: 'install',
  installationId: 3,
  accountLogin: 'octocat',
  accountType: 'User',
  accountId: 3,
  targetType: 'all',
}
const repo: GithubRepository = {
  id: 1,
  fullName: 'octocat/search',
  name: 'search',
  private: true,
  archived: false,
  pushedAt: null,
  visibility: 'private',
  defaultBranch: 'main',
  description: null,
  htmlUrl: 'https://github.com/octocat/search',
}
const pull: GithubPRDetail = {
  number: 5,
  title: 'Keep search filters',
  author: 'octocat',
  authorAvatarUrl: '',
  body: 'Old author description',
  state: 'open',
  draft: false,
  labels: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  htmlUrl: 'https://github.com/octocat/search/pull/5',
  baseRef: 'main',
  headRef: 'search',
  baseSha,
  headSha,
  merged: false,
  mergeable: true,
  mergeableState: 'clean',
  commits: 1,
  additions: 1,
  deletions: 0,
  changedFiles: 2,
  comments: 0,
  reviewComments: 0,
  requestedReviewers: [],
  assignees: [],
  milestone: null,
  reviews: [],
  conversation: [],
  files: [
    {
      filename: 'search.ts',
      status: 'modified',
      additions: 1,
      deletions: 0,
      changes: 1,
      patch: null,
      previousFilename: null,
    },
  ],
  checks: [
    {
      id: 8,
      name: 'Unit tests',
      status: 'completed',
      conclusion: 'success',
      appName: null,
      detailsUrl: null,
    },
  ],
}

let answer: GithubPRDetail | Error = pull
const opened: string[] = []
const requested: string[] = []

void mock.module('../../views/github-repo/PullRequestConversation', () => ({
  PullRequestConversation: ({ pullRef }: { pullRef: { headSha: string } }) => (
    <p>{pullRef.headSha}</p>
  ),
}))
void mock.module('../../views/github-repo/ChangedFile', () => ({ ChangedFile: () => null }))

const { GithubPullRequestView } = await import('../../views/GithubPullRequestView.tsx')

test('keeps the previous review through background changes and errors until an explicit refresh', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const detailKey = queryKeys.githubPull('team-one', 3, repo.fullName, 5)
  let loaded: string | undefined
  const page = (teamId: string) => (
    <QueryClientProvider client={client}>
      <GithubPullRequestView
        key={teamId}
        teamId={teamId}
        repo={repo}
        installation={installation}
        pullNumber={5}
        refreshKey={0}
        onCount={() => {}}
        onLoaded={(title) => {
          loaded = title
        }}
      />
    </QueryClientProvider>
  )
  const poll = async (next: typeof answer) => {
    answer = next
    await act(async () => {
      await client.refetchQueries({ queryKey: detailKey, exact: true })
    })
  }

  const start = () => {
    Object.assign(window.api, {
      atlasGetGithubPull: async (team: string) => {
        requested.push(team)
        if (answer instanceof Error) throw answer

        return answer
      },
      appOpenExternal: async (url: string) => {
        opened.push(url)
      },
    })

    return Promise.resolve(page('team-one'))
  }

  await renderUi(start, async ({ body, click, render }) => {
    async function expectText(text: string) {
      for (let i = 0; i < 30 && !body.textContent?.includes(text); i += 1)
        await act(async () => {
          await Bun.sleep(5)
        })
      assert.ok(body.textContent?.includes(text), text)
    }

    await expectText('Keep search filters')
    await click('Review summary')
    assert.equal(requested.length, 1)
    assert.ok(!body.textContent?.includes('Old author description'))
    await click('Create review summary')
    await expectText('Old author description')
    await expectText('Description by octocat')
    await expectText('Partial file list')
    await expectText('Checks reported for the head commit')
    await expectText('Unit tests')
    await expectText('Passed')
    await expectText('Manual testing has not been verified.')
    await expectText('Current version')
    assert.equal(requested.length, 2)

    const originalCapture = body.querySelector('time')?.dateTime

    await poll({ ...pull, checks: [{ ...pull.checks[0]!, conclusion: 'failure' }] })
    await expectText('Current version')
    await expectText('Passed')
    assert.equal(body.querySelector('time')?.dateTime, originalCapture)
    await click('Review again')
    await expectText('Failed')
    assert.equal(
      body.querySelector('time')?.dateTime,
      new Date(client.getQueryState(detailKey)!.dataUpdatedAt).toISOString(),
    )

    await poll({ ...pull, baseSha: nextBase, body: 'New author description', checks: [] })
    await expectText('This review is out of date.')
    await expectText('Old author description')
    await click('Compare base commits')
    assert.deepEqual(opened, [`https://github.com/octocat/search/compare/${baseSha}..${nextBase}`])

    await poll(new Error('Network down'))
    await expectText('Could not verify the version.')
    assert.ok(!body.textContent?.includes('This review is out of date.'))
    await click('Review again')
    await expectText('Old author description')

    await poll({ ...pull, headSha: 'invalid' })
    await expectText('Could not verify the version.')
    assert.ok(!body.textContent?.includes('Compare head commits'))

    await poll({ ...pull, headSha: nextHead, body: 'New author description', checks: [] })
    await expectText('Compare head commits')
    assert.ok(!body.textContent?.includes('New author description'))
    await click('Review again')
    await expectText('New author description')
    await expectText('No check results available.')
    await expectText('Current version')
    assert.ok(!body.textContent?.includes('Old author description'))

    await render(page('team-two'))
    await expectText('Review summary')
    await click('Review summary')
    await expectText('Create review summary')
    assert.ok(!body.textContent?.includes('New author description'))

    await render(page('team-one'))
    await expectText('Review summary')
    await click('Review summary')
    await expectText('New author description')

    await poll(atlasError({ code: 'pull_forbidden', message: 'Access removed' }))
    await expectText("Couldn't load from GitHub")
    assert.ok(!body.textContent?.includes('Keep search filters'))
    assert.ok(!body.textContent?.includes('New author description'))
    assert.equal(loaded, '')
    assert.equal(client.getQueryData(queryKeys.githubPullReview(detailKey)), undefined)
    await poll(new Error('Network down after access was removed'))
    await expectText("Couldn't load from GitHub")
    assert.ok(!body.textContent?.includes('Keep search filters'))
    await poll(pull)
    await expectText('Create review summary')
    await act(async () => {
      githubReviewEnabled.set(false)
    })
    assert.ok(!body.textContent?.includes('Review summary'))
    await expectText(headSha)
  })
  client.clear()
})
