// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { atlasError } from '../../api/errors'
import { setStorageAccount } from '../../app/accountStorage'

import type {
  GithubCliResult,
  GithubInstallation,
  GithubPRDetail,
  GithubPullRef,
  GithubRepository,
  GithubReviewEvent,
} from '../../types'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
notifyManager.setScheduler(queueMicrotask)

const a = 'a'.repeat(40)
const b = 'b'.repeat(40)
const target = (headSha: string): GithubPullRef => ({
  owner: 'team',
  repo: 'repo',
  number: 7,
  headSha,
})
const pull = {
  title: 'Update summary',
  author: 'author',
  state: 'open',
  merged: false,
  draft: false,
  commits: 1,
  headRef: 'fix',
  baseRef: 'main',
  additions: 1,
  deletions: 0,
}
const reviews: { head: string; event: GithubReviewEvent; body: string }[] = []
const merges: string[] = []
const comments: string[] = []
let result: GithubCliResult = { ok: true }
let refreshedPull: GithubPRDetail
let readPull: () => Promise<GithubPRDetail>

mock.module('../../api', () => ({
  api: {
    atlasGetGithubPull: () => readPull(),
    githubCliViewer: async () => ({ login: 'reviewer', avatarUrl: '' }),
    githubCliComment: async (_ref: GithubPullRef, body: string) => {
      comments.push(body)

      return result
    },
    githubCliReview: async (ref: GithubPullRef, event: GithubReviewEvent, body: string) => {
      reviews.push({ head: ref.headSha, event, body })

      return result
    },
    githubCliMerge: async (ref: GithubPullRef) => {
      merges.push(ref.headSha)

      return result
    },
  },
}))
mock.module('../../components/Avatar', () => ({ Avatar: () => null }))
mock.module('../../components/agent/MessageResponse', () => ({ MessageResponse: () => null }))
mock.module('../../components/Timestamp', () => ({ Timestamp: () => null }))
mock.module('../../components/ui/select', () => ({ AppSelect: () => null }))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => {}, error: () => {}, success: () => {} },
}))
mock.module('../../mexerica/prompt-link/CopyPromptLinkButton', () => ({
  CopyPromptLinkButton: () => null,
}))
mock.module('./ChangedFile', () => ({ ChangedFile: () => null, DiffLine: () => null }))
mock.module('./ChangedFilesTree', () => ({ ChangedFilesTree: () => null }))
mock.module('./PullRequestMergeBox', () => ({ PullRequestMergeBox: () => null }))
mock.module('./PullRequestSidebar', () => ({ PullRequestSidebar: () => null }))
mock.module('./pullRequestStatus', () => ({
  pullRequestStatus: () => ({ timeline: [], review: { reviewers: [] } }),
}))
const { PullRequestActions } = await import('./PullRequestActions')
const { GithubPullRequestView } = await import('../GithubPullRequestView')
const { createRoot } = await import('react-dom/client')

function mountActions(view: 'actions' | 'pull' = 'actions') {
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((element) => element.textContent === label)
  let refreshKey = 0

  dom.document.body.append(host)
  reviews.length = 0
  merges.length = 0
  comments.length = 0
  result = { ok: true }
  readPull = async () => refreshedPull

  return {
    host,
    button,
    render: (headSha: string, pullNumber = 7) =>
      act(async () => {
        refreshedPull = {
          ...pull,
          headSha,
          number: pullNumber,
          files: [],
          changedFiles: 0,
        } as GithubPRDetail
        root.render(
          view === 'pull' ? (
            <QueryClientProvider client={client}>
              <GithubPullRequestView
                teamId="team"
                installation={{ installationId: 1 } as GithubInstallation}
                repo={{ fullName: 'team/repo', name: 'repo' } as GithubRepository}
                pullNumber={pullNumber}
                refreshKey={refreshKey++}
                onCount={() => {}}
                onLoaded={() => {}}
              />
            </QueryClientProvider>
          ) : (
            <PullRequestActions
              pull={refreshedPull}
              pullRef={target(headSha)}
              canUseCurrentVersion
              onChanged={() => {}}
            />
          ),
        )
      }),
    type: (text: string) =>
      act(async () => {
        const field = host.querySelector('textarea')!

        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(
          field,
          text,
        )
        field.dispatchEvent(new dom.Event('input', { bubbles: true }))
      }),
    click: (label: string) => act(async () => button(label)?.click()),
    close: async () => {
      await act(async () => root.unmount())
      client.clear()
      host.remove()
    },
  }
}

test('a refreshed head requires confirmation before sending a review or merge', async () => {
  const view = mountActions()

  try {
    await view.render(a)
    await view.type('Checked the import.')
    expect(view.button('Request changes')?.disabled).toBe(false)
    await view.render(b)

    for (const label of ['Approve', 'Request changes', 'Merge']) {
      expect(view.button(label)?.disabled).toBe(true)
      await view.click(label)
    }
    expect(reviews).toEqual([])
    expect(merges).toEqual([])
    expect(view.host.querySelector('textarea')?.value).toBe('Checked the import.')
    expect(view.host.querySelector('[role="status"]')?.textContent).toContain(
      'A newer version is available.',
    )

    await view.click('Confirm current version')
    await view.click('Approve')
    await view.click('Merge')
    expect(reviews).toEqual([{ head: b, event: 'APPROVE', body: 'Checked the import.' }])
    expect(merges).toEqual([b])

    await view.render(a)
    expect(view.button('Merge')?.disabled).toBe(true)
  } finally {
    await view.close()
  }
})

test('a head rejected by GitHub stays blocked until a new version has been read', async () => {
  const view = mountActions()

  try {
    await view.render(a)
    result = { ok: false, code: 'head_changed', message: '' }
    await view.click('Approve')
    expect(view.button('Approve')?.disabled).toBe(true)
    expect(view.button('Confirm current version')).toBeUndefined()
    await view.render(a)
    expect(view.button('Merge')?.disabled).toBe(true)
    await view.render(b)
    expect(view.button('Confirm current version')?.disabled).toBe(false)
  } finally {
    await view.close()
  }
})

test('a refresh on Files changed cannot confirm a version when returning to Conversation', async () => {
  const view = mountActions('pull')

  try {
    await view.render(a)
    await view.type('Draft for the first version.')
    await view.click('Files changed (0)')
    expect(Boolean(view.button('Approve')?.closest('[hidden]'))).toBe(true)
    await view.render(b)
    await view.click('Conversation (0)')

    expect(view.button('Approve')?.closest('[hidden]')).toBeNull()
    expect(view.button('Approve')?.disabled).toBe(true)
    expect(view.button('Merge')?.disabled).toBe(true)
    expect(view.host.querySelector('textarea')?.value).toBe('Draft for the first version.')
    await view.click('Approve')
    await view.click('Merge')
    expect(reviews).toEqual([])
    expect(merges).toEqual([])

    await view.click('Confirm current version')
    await view.click('Merge')
    expect(merges).toEqual([b])
  } finally {
    await view.close()
  }
})

test('a draft survives a failed manual refresh and retry but a newer version needs confirmation', async () => {
  const view = mountActions('pull')
  const refresh = Promise.withResolvers<GithubPRDetail>()

  try {
    await view.render(a)
    await view.type('Draft for the first version.')
    expect(view.button('Request changes')?.disabled).toBe(false)

    readPull = () => refresh.promise
    await view.render(a)
    expect(view.button('Request changes')?.disabled).toBe(true)

    await act(async () => refresh.reject(new Error('GitHub unavailable')))
    expect(view.host.querySelector('[role="status"]')?.textContent).toBe(
      'Could not verify the current version on GitHub.',
    )
    expect(view.host.querySelector('textarea')?.value).toBe('Draft for the first version.')
    for (const label of ['Approve', 'Request changes', 'Comment', 'Merge']) {
      expect(view.button(label)?.disabled).toBe(true)
      await view.click(label)
    }
    expect(reviews).toEqual([])
    expect(merges).toEqual([])
    expect(comments).toEqual([])

    readPull = async () => ({ ...refreshedPull, headSha: b })
    await view.click('Try again')

    expect(view.button('Try again')).toBeUndefined()
    expect(view.host.querySelector('textarea')?.value).toBe('Draft for the first version.')
    expect(view.button('Request changes')?.disabled).toBe(true)
    await view.click('Confirm current version')
    await view.click('Request changes')
    expect(reviews).toEqual([
      { head: b, event: 'REQUEST_CHANGES', body: 'Draft for the first version.' },
    ])
  } finally {
    await view.close()
  }
})

test('retrying the same version restores review actions with the draft intact', async () => {
  const view = mountActions('pull')

  try {
    await view.render(a)
    await view.type('My review.')
    readPull = async () => {
      throw new Error('GitHub unavailable')
    }
    await view.render(a)
    expect(view.button('Approve')?.disabled).toBe(true)

    readPull = async () => refreshedPull
    await view.click('Try again')
    expect(view.button('Approve')?.disabled).toBe(false)
    expect(view.host.querySelector('textarea')?.value).toBe('My review.')
  } finally {
    await view.close()
  }
})

test('a draft stays with its pull request and Desktop account even when the version is shared', async () => {
  const view = mountActions('pull')

  try {
    await view.render(a)
    await view.type('My review of pull request 7.')
    await view.render(a, 8)
    expect(view.host.querySelector('textarea')?.value).toBe('')

    await view.type('My review of pull request 8.')
    setStorageAccount('another-account')
    await view.render(a, 8)
    expect(view.host.querySelector('textarea')?.value).toBe('')
  } finally {
    await view.close()
    setStorageAccount(null)
  }
})

test.each(['pull_forbidden', 'pull_not_found'])(
  'a refresh that returns %s removes the cached pull request even when the next read fails',
  async (code) => {
    const view = mountActions('pull')

    try {
      await view.render(a)
      await view.type('My review.')
      readPull = async () => {
        throw atlasError({ code, message: 'Unavailable' })
      }
      await view.render(a)
      expect(view.host.querySelector('h1')).toBeNull()
      expect(view.host.querySelector('textarea')).toBeNull()

      readPull = async () => {
        throw new Error('GitHub unavailable')
      }
      await view.click('Try again')
      expect(view.host.querySelector('h1')).toBeNull()
      expect(view.host.querySelector('textarea')).toBeNull()
    } finally {
      await view.close()
    }
  },
)
