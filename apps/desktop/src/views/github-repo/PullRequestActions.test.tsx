// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { GithubCliResult, GithubPRDetail, GithubPullRef, GithubReviewEvent } from '../../types'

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
}
const reviews: Array<{ head: string; event: GithubReviewEvent; body: string }> = []
const merges: string[] = []
let result: GithubCliResult = { ok: true }

mock.module('../../api', () => ({
  api: {
    githubCliViewer: async () => ({ login: 'reviewer', avatarUrl: '' }),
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
mock.module('../../components/ui/select', () => ({ AppSelect: () => null }))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => {}, error: () => {}, success: () => {} },
}))
mock.module('../../mexerica/prompt-link/CopyPromptLinkButton', () => ({
  CopyPromptLinkButton: () => null,
}))

const { PullRequestActions } = await import('./PullRequestActions')
const { createRoot } = await import('react-dom/client')

function mountActions() {
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((element) => element.textContent === label)

  dom.document.body.append(host)
  reviews.length = 0
  merges.length = 0
  result = { ok: true }

  return {
    host,
    button,
    render: (headSha: string) =>
      act(async () => {
        root.render(
          <PullRequestActions
            pull={{ ...pull, headSha } as GithubPRDetail}
            pullRef={target(headSha)}
            onChanged={() => {}}
          />,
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
      'pull request changed',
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
