// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: FrameRequestCallback) =>
    setTimeout(() => cb(0), 0) as unknown as number,
  cancelAnimationFrame: (id: number) => clearTimeout(id),
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

const { askDraftChoice } = await import('./draftPromptStore')
const { PromptLinkDraftPromptHost } = await import('./draftPrompt')
const { PROMPT_LINK_ENABLED_KEY, promptLinkPayload, setPromptLinkEnabled } =
  await import('./preference')
const { publicChatDraft } = await import('../public-chat-draft')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setPromptLinkEnabled(true)
})

test('draft carries title and context and never auto-sends', () => {
  const draft = publicChatDraft(
    {
      prompt: 'Review the change',
      files: ['/repo/a.ts'],
      repo: 'owner/repo',
      pr: 7,
      title: 'Fix login',
    },
    3,
  )

  assert.equal(draft.autoSend, false)
  assert.equal(draft.newChat, true)
  assert.ok(draft.text.includes('Title: Fix login'))
  assert.ok(draft.text.includes('Review the change'))
  assert.ok(draft.text.includes('Repository: owner/repo'))
  assert.ok(draft.text.includes('Pull request: #7'))
})

test('with the switch off new context fields are ignored and the basic link stays', () => {
  setPromptLinkEnabled(false)
  assert.equal(dom.localStorage.getItem(PROMPT_LINK_ENABLED_KEY), 'off')
  assert.deepEqual(
    promptLinkPayload({
      prompt: 'hi',
      files: [],
      projectId: 'p',
      groupId: 'g',
      repo: 'a/b',
      pr: 1,
      title: 'T',
    }),
    { prompt: 'hi', files: [] },
  )
  const draft = publicChatDraft(
    { prompt: 'Review', files: [], projectId: 'p', repo: 'owner/repo', pr: 7, title: 'Fix login' },
    4,
  )

  assert.equal(draft.text, 'Review')
  assert.equal(draft.autoSend, false)
})

test('dialog host offers new task, replace and cancel', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(PromptLinkDraftPromptHost)))
  let choice: string | undefined
  const pending = askDraftChoice().then((value) => {
    choice = value
  })

  await act(async () => {})
  const buttons = [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim())

  assert.deepEqual(
    buttons.map((b) => b.textContent),
    ['Cancel', 'Open in a new task', 'Replace draft'],
  )
  const replace = buttons.find((b) => b.textContent === 'Replace draft')

  await act(async () => {
    replace?.click()
  })
  await act(async () => {
    await pending
  })
  assert.equal(choice, 'replace')
  await act(() => root.unmount())
})
