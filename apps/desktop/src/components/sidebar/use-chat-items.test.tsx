import assert from 'node:assert/strict'

import { setSystemTime, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Item } from './types'
import type { AgentConversation } from '../../api'

const NOW = Date.parse('2026-11-13T10:00:00Z')

// Nothing else about the row changes when a snooze ends: not its conversation, not its runtime state.
test('a row says it waits once its question comes back from a snooze', async () => {
  const dom = new Window()

  Object.assign(globalThis, {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const { createRoot } = await import('react-dom/client')
  const { useChatItems } = await import('./use-chat-items')
  const rows: AgentConversation[] = [
    {
      sessionId: 'task',
      teamId: 'team',
      title: 'Task',
      firstMessage: 'Task',
      messageCount: 1,
      createdAt: '2026-11-13T00:00:00Z',
      lastActiveAt: '2026-11-13T00:00:00Z',
      inputRequests: [
        {
          id: 'q',
          category: 'decision',
          question: 'Ship it?',
          askedAt: '2026-11-13T00:00:00Z',
          status: 'open',
          snoozedUntil: new Date(NOW + 1000).toISOString(),
        },
      ],
    },
  ]
  let items: Item[] = []

  function Fixture(_props: { poll: number }) {
    items = useChatItems({
      agentSessions: rows,
      teamId: 'team',
      chatShown: false,
      agentSessionId: null,
    })

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const render = (poll: number) => act(() => root.render(createElement(Fixture, { poll })))

  try {
    setSystemTime(NOW)
    await render(1)
    const [snoozed] = items

    assert.notEqual(snoozed.dot, 'waiting')
    await render(2)
    assert.equal(items[0], snoozed)
    setSystemTime(NOW + 1000)
    await render(3)
    assert.equal(items[0].dot, 'waiting')
  } finally {
    await act(() => root.unmount())
    setSystemTime()
  }
})

test('refreshes a titled inactive conversation only for its owner and team', async () => {
  const dom = new Window()

  Object.assign(globalThis, {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const { createRoot } = await import('react-dom/client')
  const { useChatItems } = await import('./use-chat-items')
  const { claimComposerDrafts, composerDraftKey, saveComposerDraft } =
    await import('../agent/panel/composerDrafts')
  const base: AgentConversation = {
    sessionId: 'one',
    teamId: 'team',
    title: 'Budget',
    firstMessage: 'Budget',
    messageCount: 1,
    createdAt: '2026-11-13T00:00:00Z',
    lastActiveAt: '2026-11-13T00:00:00Z',
  }
  const rows = [
    base,
    { ...base, sessionId: 'other', title: 'Other' },
    { ...base, sessionId: 'untitled', title: '' },
  ]
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const key = composerDraftKey('team', 'one')
  let items: Item[] = []

  function Fixture({
    active,
    userId,
    teamId,
  }: {
    active?: string
    userId: string
    teamId: string
  }) {
    items = useChatItems({
      agentSessions: rows,
      teamId,
      userId,
      agentSessionId: active ?? null,
      chatShown: Boolean(active),
    })

    return null
  }

  const render = (active?: string, userId = 'owner', teamId = 'team') =>
    act(() => root.render(createElement(Fixture, { active, userId, teamId })))
  const save = (text: string, filePaths: string[] = [], draftKey = key) =>
    act(() => saveComposerDraft(draftKey, { text, filePaths, folderPaths: [] }))

  claimComposerDrafts('owner')
  try {
    await render('one')
    const other = items[1]

    await save('secret draft')
    assert.equal(items[0].hasDraft, undefined)
    await render()
    assert.equal(items[0].hasDraft, true)
    assert.equal(items[1], other)
    assert.equal(items[0].label, 'Budget')
    assert.equal(items[0].preview, undefined)

    await save('also secret', [], composerDraftKey('team', 'untitled'))
    assert.equal(items[2].hasDraft, undefined)
    await save('   ', ['only-file.xlsx'])
    assert.equal(items[0].hasDraft, undefined)

    await save('x'.repeat(100_001))
    assert.equal(items[0].hasDraft, true)
    await render(undefined, 'visitor')
    assert.equal(items[0].hasDraft, undefined)
    await render(undefined, 'owner', 'other-team')
    assert.equal(items[0].hasDraft, undefined)
    await render()
    assert.equal(items[0].hasDraft, true)

    await save('')
    assert.equal(items[0].hasDraft, undefined)
    await act(() => {
      const storageKey = 'nuphos.agent.composerDrafts.v1'

      dom.localStorage.setItem(
        storageKey,
        JSON.stringify({ owner: 'owner', drafts: { [key]: { text: 'from another window' } } }),
      )
      dom.dispatchEvent(new dom.StorageEvent('storage', { key: storageKey }))
    })
    assert.equal(items[0].hasDraft, true)
    await act(() => claimComposerDrafts('visitor'))
    assert.equal(items[0].hasDraft, undefined)
  } finally {
    await act(() => root.unmount())
  }
})
