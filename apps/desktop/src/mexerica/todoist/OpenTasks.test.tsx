import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { listenOpenInApp } from '../../app/workspace/openInApp'
import { useComposerSeed } from '../../components/agent/panel/useComposerSeed'
import { useComposerState } from '../../components/agent/panel/useComposerState'
import { channelSeed, consumeChannelSeed } from '../../components/channels/channelSeed'
import { CurrentUserContext } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { OpenTasks } from './OpenTasks'

import type { TodoistAccount } from '../../../shared/mexerica/todoist'

test('an archived chat stays archived; only the new private composer receives the request', async () => {
  const dom = new Window()
  const user = { id: 'me', name: 'Test', email: 'test@example.invalid', username: 'test' }
  const account: TodoistAccount = {
    email: user.email,
    name: user.name,
    status: 'active',
    readOnly: true,
    bots: [{ botId: 'bot', effects: ['read'] }],
    allProjects: false,
    projectIds: ['project'],
  }
  const chat = {
    teamId: 'team',
    kind: 'channel',
    faces: [{ id: 'bot', agent: true }],
    agentSessionIds: ['bot'],
    isOwner: true,
    owner: user,
    generalAccess: 'none',
    readOnly: false,
  }
  const added: string[][] = []
  const api = {
    mexericaTodoistList: async () => ({ available: true, openTasks: true, bots: account }),
    mexericaTodoistProjects: async () => [{ id: 'project' }],
    agentListConversations: async () => ({
      conversations: [{ ...chat, sessionId: 'old', archivedAt: '2026-01-01' }],
    }),
    agentCreateChannel: async () => ({ sessionId: 'fresh' }),
    agentAddChannelAgent: async (id: string, team: string, bot: string) =>
      added.push([id, team, bot]),
    agentGetConversation: async (sessionId: string) => ({ ...chat, sessionId }),
  }

  Object.assign(globalThis, {
    window: Object.assign(dom, { api }),
    document: dom.document,
    CustomEvent: dom.CustomEvent,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.document.body as unknown as HTMLElement)
  const opened: string[] = []
  const stop = listenOpenInApp(new Map([['pane', (href: string) => opened.push(href)]]), 'pane')
  let draft = 'Draft'
  const sent: string[] = []

  function Composer() {
    const state = useComposerState({
      hero: false,
      readOnly: false,
      streaming: false,
      autoFocus: false,
    })

    useComposerSeed(state, {
      pendingSeed: channelSeed('fresh'),
      readOnly: false,
      streaming: false,
      sendBlocked: false,
      clearDraft: () => {
        draft = ''
      },
      insertText: (text, options) => {
        draft = options?.appendToEnd ? draft + text : text
      },
      insertMention: () => assert.fail('unexpected mention'),
      onSend: (text) => {
        sent.push(text)

        return true
      },
    })

    return null
  }

  try {
    await act(() =>
      root.render(
        <CurrentUserContext.Provider value={user}>
          <OpenTasks
            teamId="team"
            account={account}
            bots={[{ sessionId: 'bot', title: 'Bot' }]}
            projects={[{ value: 'project', label: 'Test' }]}
            saving={false}
          />
        </CurrentUserContext.Provider>,
      ),
    )
    const button = [...dom.document.querySelectorAll('button')].find(
      (row) => row.textContent === 'View open tasks',
    )

    assert.ok(button)
    await act(async () => {
      button.click()
    })
    assert.deepEqual(added, [['fresh', 'team', 'bot']])
    assert.equal(channelSeed('old'), null)
    assert.equal(opened.length, 1)
    assert.match(opened[0]!, /fresh/)
    await act(() => root.render(<Composer />))
    await act(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    })
    assert.match(draft, /^DraftShow open tasks only in Todoist project project\./)
    assert.deepEqual(sent, [])
  } finally {
    stop()
    await act(() => root.unmount())
    consumeChannelSeed('fresh')
    queryClient.clear()
    await dom.happyDOM.close()
  }
})

test('the composer offers Todoist only in a writable private chat with an owned live Bot', async () => {
  const { todoistDraftDestination } = await import('./draft-destination')
  const own = { teamId: 'team', isOwner: true, owner: { id: 'me' } }
  const chat = {
    ...own,
    kind: 'channel',
    sessionId: 'channel',
    agentSessionIds: ['bot'],
    faces: [{ id: 'bot', agent: {} }],
    generalAccess: 'none',
    readOnly: false,
    participantIds: ['me'],
  }
  const bot = { ...own, sessionId: 'bot', avatar: '05-rembrandt', title: 'Tarefas' }
  const agents = [{ sessionId: 'bot', title: 'Tarefas', ownerId: 'me' }]
  const eligible = (overrides: object = {}, botChanges: object = {}, faces = agents) =>
    todoistDraftDestination(
      'team',
      'me',
      { ...chat, ...overrides } as never,
      { ...bot, ...botChanges } as never,
      faces,
    )

  assert.equal(eligible()?.botId, 'bot')
  for (const override of [
    { participantIds: ['me', 'another-person'] },
    { generalAccess: 'reply' },
    { generalAccess: undefined },
    { readOnly: true },
    { archivedAt: '2026-01-01' },
    { externalBotDirect: true },
    { activitySource: { linkedSlackThread: true } },
    { teamId: 'another-team' },
    { group: true },
  ])
    assert.equal(eligible(override), undefined)
  assert.equal(eligible({}, { berga: true }), undefined)
  assert.equal(eligible({}, { owner: { id: 'another-person' } }), undefined)
  assert.equal(
    eligible({}, {}, [...agents, { ...agents[0]!, sessionId: 'another-bot' }]),
    undefined,
  )
})
