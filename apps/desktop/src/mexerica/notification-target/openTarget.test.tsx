import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { InboxQuestion } from '../../views/inbox/inboxItems'
import type { OpenTargetDeps } from './openTarget'
import type { Timers } from './timers'

const toasts: string[] = []
const opened: { teamId: string; id: string }[] = []
let rows: InboxQuestion[] | null = null

mock.module('../../components/ui/toast', () => ({
  toast: { info: (text: string) => toasts.push(text) },
}))
mock.module('../../views/inbox/useInboxQuestions', () => ({ useInboxQuestions: () => rows }))
mock.module('../search/inboxSearch', () => ({
  openInboxQuestion: (teamId: string, row: InboxQuestion, open: (id: string) => void) => {
    opened.push({ teamId, id: row.request.id })
    open('team.inbox')
  },
}))
mock.module('../../app/workspace/WorkspacePaneContext', () => ({ useWorkspacePane: () => null }))
mock.module('./inboxRefetch', () => ({
  LISTING_WAIT_MS: 6000,
  refetchInboxSources: async () => {},
}))

const { openNotificationTarget } = await import('./openTarget')
const { NotificationTargetHost } = await import('./NotificationTargetHost')
const { setPendingInboxTarget } = await import('./pendingStore')

const TEAM = 'team-a'

function fakeTimers() {
  const queue: { run: () => void; ms: number; id: number; live: boolean }[] = []
  let ids = 0
  const timers: Timers = {
    setTimeout: (run, ms) => {
      const entry = { run, ms, id: ++ids, live: true }

      queue.push(entry)

      return entry.id
    },
    clearTimeout: (id) => {
      const entry = queue.find((item) => item.id === id)

      if (entry) entry.live = false
    },
  }
  const fire = async (ms: number) => {
    for (const entry of queue.filter((item) => item.live && item.ms === ms)) {
      entry.live = false
      await act(async () => entry.run())
    }
  }

  return { timers, fire }
}

function setUpDom() {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const approvalRow = (toolCallId: string, timedOut = false) =>
  ({
    conversation: { sessionId: 'sess-1' },
    request: {
      id: `tool-approval:w-${toolCallId}`,
      category: 'tool-approval',
      toolCallId,
      approvalTimedOut: timedOut,
    },
  }) as unknown as InboxQuestion

function deps(over: Partial<OpenTargetDeps> = {}) {
  const log: string[] = []
  const locates: unknown[] = []
  const value: OpenTargetDeps = {
    teams: [{ id: TEAM }, { id: 'team-b' }],
    currentTeamId: () => TEAM,
    enterTeam: (id) => void log.push(`enter:${id}`),
    openConversation: (sessionId, teamId) => void log.push(`open:${sessionId}:${String(teamId)}`),
    openInbox: (teamId) => void log.push(`inbox:${teamId}`),
    setLocate: (locate) => void locates.push(locate),
    openChannelAtPost: (channel, post, onMissing) => {
      log.push(`post:${channel}:${post}`)
      onMissing()
    },
    jumpToPost: () => false,
    ...over,
  }

  return { value, log, locates }
}

async function mountHost(timers: Timers, refetch = async () => {}) {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(NotificationTargetHost, { timers, refetch })))

  return { dom, root }
}

const reset = () => {
  toasts.length = 0
  opened.length = 0
  rows = null
  setPendingInboxTarget(null)
}

test('no target is the old click: the caller opens the conversation', () => {
  reset()
  const { value, log } = deps()

  assert.equal(openNotificationTarget({ sessionId: 's', teamId: TEAM }, value), false)
  assert.equal(openNotificationTarget({ sessionId: 's', target: { kind: 'zzz' } }, value), false)
  assert.deepEqual(log, [])
})

test('a team that is not this account’s opens nothing and says so', () => {
  reset()
  const { value, log } = deps()

  assert.equal(
    openNotificationTarget(
      { sessionId: 's', teamId: 'other', target: { kind: 'reply', messageId: 'm1' } },
      value,
    ),
    true,
  )
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, ["This notification is from a team that isn't open in this account."])
})

test('another team of the account is entered first', () => {
  reset()
  const { value, log, locates } = deps()

  openNotificationTarget(
    { sessionId: 's', teamId: 'team-b', target: { kind: 'reply', messageId: 'm1' } },
    value,
  )
  assert.deepEqual(log, ['enter:team-b', 'open:s:team-b'])
  assert.deepEqual(locates.at(-1), {
    sessionId: 's',
    target: { messageId: 'm1' },
    missingNotice: "We couldn't find that message anymore, so we opened the conversation.",
  })
})

test('a failure with a card locates the card', () => {
  reset()
  const { value, locates } = deps()

  openNotificationTarget(
    { sessionId: 's', teamId: TEAM, target: { kind: 'failure', toolCallId: 'c9' } },
    value,
  )
  assert.deepEqual((locates.at(-1) as { target: unknown }).target, { toolCallId: 'c9' })
})

test('a mention opens the channel at its post, and says so when the post is gone', async () => {
  reset()
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers })

  openNotificationTarget(
    { sessionId: 'chan', teamId: TEAM, target: { kind: 'mention', messageId: 'p1' } },
    value,
  )
  assert.deepEqual(log, ['open:chan:team-a', 'post:chan:p1'])
  await fire(1500)
  assert.deepEqual(toasts, ["We couldn't find that message in the channel anymore."])
})

test('a mention whose post shows up on the second look does not warn', async () => {
  reset()
  const { timers, fire } = fakeTimers()
  const { value } = deps({ timers, jumpToPost: () => true })

  openNotificationTarget(
    { sessionId: 'chan', teamId: TEAM, target: { kind: 'mention', messageId: 'p1' } },
    value,
  )
  await fire(1500)
  assert.deepEqual(toasts, [])
})

test('an approval listed in the Inbox opens its row and focuses its card', async () => {
  reset()
  rows = [approvalRow('c1')]
  const { timers } = fakeTimers()
  const { value, log, locates } = deps({ timers })
  const { dom } = await mountHost(timers)
  const card = dom.document.createElement('article')

  card.setAttribute('data-inbox-card', 'tool-approval:w-c1')
  card.setAttribute('tabindex', '-1')
  dom.document.body.append(card)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  assert.deepEqual(opened, [{ teamId: TEAM, id: 'tool-approval:w-c1' }])
  assert.deepEqual(log, ['inbox:team-a'])
  assert.equal(locates.at(-1), null)
  assert.equal(dom.document.activeElement, card)
  assert.ok(card.classList.contains('ring-line-focus'))
  assert.deepEqual(toasts, [])
})

test('an expired approval opens its row and says it is over', async () => {
  reset()
  rows = [approvalRow('c1', true)]
  const { timers } = fakeTimers()
  const { value } = deps({ timers })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  assert.equal(opened.length, 1)
  assert.deepEqual(toasts, ['This approval was already answered or has expired.'])
})

test('an approval the Inbox does not have, after one more listing, opens the conversation', async () => {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  const { value, log, locates } = deps({ timers })
  const refetched = { count: 0 }

  await mountHost(timers, async () => {
    refetched.count += 1
  })
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  assert.equal(refetched.count, 1)
  assert.deepEqual(log, ['open:sess-1:team-a'])
  assert.deepEqual(locates.at(-1), {
    sessionId: 'sess-1',
    target: { toolCallId: 'c1' },
    missingNotice: 'This approval was already answered or has expired.',
  })
  assert.equal(opened.length, 0)
})

test('a listing that arrives late still finds the row', async () => {
  reset()
  rows = null
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers })
  const { root } = await mountHost(timers)

  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  assert.deepEqual(opened, [])
  rows = [
    { conversation: { sessionId: 'sess-1' }, request: { id: 'q1', category: 'approval' } } as never,
  ]
  await act(() => root.render(createElement(NotificationTargetHost, { timers })))
  await fire(6000)
  assert.deepEqual(opened, [{ teamId: TEAM, id: 'q1' }])
  assert.deepEqual(log, ['inbox:team-a'])
})

test('a listing that never arrives falls back to the conversation after the wait', async () => {
  reset()
  rows = null
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  await fire(6000)
  await act(async () => {})
  await fire(0)
  assert.deepEqual(log, ['open:sess-1:team-a'])
})

test('the latest click wins over one still waiting', async () => {
  reset()
  rows = null
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'old', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'new', teamId: TEAM, target: { kind: 'reply', messageId: 'm2' } },
      value,
    )
  })
  await fire(6000)
  await act(async () => {})
  await fire(0)
  assert.deepEqual(log, ['open:new:team-a'])
  assert.deepEqual(opened, [])
})
