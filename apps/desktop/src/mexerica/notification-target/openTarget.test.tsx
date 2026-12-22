import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode } from 'react'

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
  REFETCH_CAP_MS: 4000,
  refetchInboxSources: async () => {},
}))

const { isForThisAccount, openNotificationTarget: openRaw } = await import('./openTarget')
const { NotificationTargetHost } = await import('./NotificationTargetHost')
const { setPendingInboxTarget } = await import('./pendingStore')
const { setNotificationLocate } = await import('./locateStore')

const TEAM = 'team-a'

let counter = 0
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const nextSeq = (step = 1) => {
  counter += step

  return counter
}
const openNotificationTarget = (
  payload: Parameters<typeof openRaw>[0],
  value: OpenTargetDeps,
  clickSeq: unknown = nextSeq(),
) => openRaw({ ...payload, clickSeq }, value)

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
    openConversation: (sessionId, teamId) => void log.push(`open:${sessionId}:${String(teamId)}`),
    openInbox: (teamId) => void log.push(`inbox:${teamId}`),
    confirmAccess: async () => true,
    stillAllowed: () => true,
    setLocate: (locate) =>
      void locates.push(
        locate && {
          sessionId: locate.sessionId,
          target: locate.target,
          missingNotice: locate.missingNotice,
        },
      ),
    openChannelAtPost: (channel, post, { onMissing }) => {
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
  setNotificationLocate(null)
  toasts.length = 0
  opened.length = 0
  rows = null
  setPendingInboxTarget(null)
}

const FOREIGN = "This notification is from a team that isn't open in this account."
const denied = { confirmAccess: async () => false }
const APPROVAL_GONE = 'This approval was already answered or has expired.'
const QUESTION_GONE = 'This question was already answered or is no longer open.'

test('a click with no target opens the conversation after the checks; a bad target is refused', async () => {
  reset()
  const { value, log, locates } = deps()

  assert.equal(openNotificationTarget({ sessionId: 's', teamId: TEAM }, value), true)
  await flush()
  assert.deepEqual(log, ['open:s:team-a'])
  assert.equal(locates.at(-1), null)
  log.length = 0
  for (const bad of [{ kind: 'zzz' }, 'reply', null, 7]) {
    assert.equal(openNotificationTarget({ sessionId: 's', teamId: TEAM, target: bad }, value), true)
  }
  await flush()
  assert.deepEqual(log, [])
})

test('a click with no target and no access opens nothing', async () => {
  reset()
  const { value, log } = deps(denied)

  assert.equal(openNotificationTarget({ sessionId: 's', teamId: TEAM }, value), true)
  await flush()
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [FOREIGN])
})

test('a request with no click order (the dock) touches nothing that waits', async () => {
  reset()
  const { timers } = fakeTimers()
  const { value, log, locates } = deps({ timers })

  openNotificationTarget(
    { sessionId: 's', teamId: TEAM, target: { kind: 'reply', messageId: 'm1' } },
    value,
  )
  await flush()
  const before = locates.length

  assert.equal(openRaw({ sessionId: 's', teamId: TEAM }, value), false)
  for (const bad of [0, -1, 1.5, '3', Number.NaN, null]) {
    assert.equal(openNotificationTarget({ sessionId: 's', teamId: TEAM }, value, bad), false)
  }
  assert.equal(locates.length, before)
  assert.deepEqual(log, ['open:s:team-a'])
})

test('a click that arrives after a newer one was followed is ignored', async () => {
  reset()
  const { value, log } = deps()
  const reply = (id: string) => ({ kind: 'reply', messageId: id })
  const newest = nextSeq(2)

  assert.equal(
    openNotificationTarget({ sessionId: 'new', teamId: TEAM, target: reply('b') }, value, newest),
    true,
  )
  assert.equal(
    openNotificationTarget(
      { sessionId: 'old', teamId: TEAM, target: reply('a') },
      value,
      newest - 1,
    ),
    true,
  )
  assert.equal(
    openNotificationTarget({ sessionId: 'same', teamId: TEAM, target: reply('c') }, value, newest),
    true,
  )
  await flush()
  assert.deepEqual(log, ['open:new:team-a'])
})

test('a click with no target ends the locate of the one before it', async () => {
  reset()
  const { value, locates } = deps()

  openNotificationTarget(
    { sessionId: 's', teamId: TEAM, target: { kind: 'reply', messageId: 'm1' } },
    value,
  )
  await flush()
  assert.ok(locates.at(-1))
  assert.equal(openNotificationTarget({ sessionId: 's', teamId: TEAM }, value), true)
  assert.equal(locates.at(-1), null)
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

test('another team of the account than the open one is refused: no team is entered, no access is asked', async () => {
  reset()
  const asked: string[] = []
  const { value, log, locates } = deps({
    confirmAccess: async (sessionId, teamId) => {
      asked.push(`${sessionId}:${teamId}`)

      return true
    },
  })

  assert.equal(
    openNotificationTarget(
      { sessionId: 's', teamId: 'team-b', target: { kind: 'reply', messageId: 'm1' } },
      value,
    ),
    true,
  )
  await flush()
  assert.deepEqual(asked, [])
  assert.deepEqual(log, [])
  assert.deepEqual(locates, [null])
  assert.deepEqual(toasts, [FOREIGN])
})

test('a click that names no team is refused: it is not given the one on screen', async () => {
  reset()
  const asked: string[] = []
  const { value, log } = deps({
    confirmAccess: async (sessionId) => {
      asked.push(sessionId)

      return true
    },
  })

  openNotificationTarget({ sessionId: 's' }, value)
  openNotificationTarget({ sessionId: 's', target: { kind: 'reply', messageId: 'm1' } }, value)
  await flush()
  assert.deepEqual(asked, [])
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [FOREIGN, FOREIGN])
})

test('what runs after the conversation is up asks again: newest click, same account, same team', async () => {
  reset()
  let open = TEAM
  let same = true
  const guards: (() => boolean)[] = []
  const { value } = deps({
    currentTeamId: () => open,
    stillAllowed: () => same,
    setLocate: (locate) => {
      if (locate) guards.push(locate.stillGo)
    },
    openChannelAtPost: (_channel, _post, { stillGo }) => void guards.push(stillGo),
  })
  const all = () => guards.map((stillGo) => stillGo())

  for (const target of [
    { kind: 'reply', messageId: 'm1' },
    { kind: 'mention', messageId: 'p1' },
  ]) {
    guards.length = 0
    openNotificationTarget({ sessionId: 's', teamId: TEAM, target }, value)
    await flush()
    assert.deepEqual(all(), [true])
    open = 'team-b'
    assert.deepEqual(all(), [false])
    open = TEAM
    same = false
    assert.deepEqual(all(), [false])
    same = true
    assert.deepEqual(all(), [true])
  }
  openNotificationTarget({ sessionId: 'newer', teamId: TEAM }, value)
  assert.deepEqual(all(), [false])
})

test('the open team changing while access is read refuses the click, with the neutral note', async () => {
  reset()
  let open = TEAM
  const { value, log, locates } = deps({
    currentTeamId: () => open,
    confirmAccess: async () => {
      open = 'team-b'

      return true
    },
  })

  openNotificationTarget(
    { sessionId: 's', teamId: TEAM, target: { kind: 'reply', messageId: 'm1' } },
    value,
  )
  await flush()
  assert.deepEqual(log, [])
  assert.deepEqual(locates, [null])
  assert.deepEqual(toasts, [FOREIGN])
})

test('the window changing account while access is read: nothing opens, nothing shows', async () => {
  reset()
  let same = true
  const { value, log, locates } = deps({
    stillAllowed: () => same,
    confirmAccess: async () => {
      same = false

      return true
    },
  })

  for (const target of [
    { kind: 'reply', messageId: 'm1' },
    { kind: 'mention', messageId: 'p1' },
    { kind: 'approval', toolCallId: 'c1' },
    undefined,
  ]) {
    same = true
    openNotificationTarget({ sessionId: 's', teamId: TEAM, target }, value)
    await flush()
  }
  assert.deepEqual(log, [])
  assert.ok(locates.every((locate) => locate === null))
  assert.deepEqual(toasts, [])
})

test('a mention whose team or account changed before the second look is not judged on screen', async () => {
  reset()
  let open = TEAM
  const { timers, fire } = fakeTimers()
  const { value } = deps({ timers, currentTeamId: () => open })

  openNotificationTarget(
    { sessionId: 'chan', teamId: TEAM, target: { kind: 'mention', messageId: 'p1' } },
    value,
  )
  await flush()
  open = 'team-b'
  await fire(1500)
  assert.deepEqual(toasts, [])
})

test('a failure with a card locates the card', async () => {
  reset()
  const { value, locates } = deps()

  openNotificationTarget(
    { sessionId: 's', teamId: TEAM, target: { kind: 'failure', toolCallId: 'c9' } },
    value,
  )
  await flush()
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
  await flush()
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
  await flush()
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

test('a card drawn after the account or the team changed gets no ring and no focus', async () => {
  for (const change of ['none', 'account', 'team']) {
    reset()
    rows = [approvalRow('c1')]
    let open = TEAM
    let same = true
    const { timers, fire } = fakeTimers()
    const { value, log } = deps({
      timers,
      currentTeamId: () => open,
      stillAllowed: () => same,
    })
    const { dom } = await mountHost(timers)

    await act(async () => {
      openNotificationTarget(
        { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
        value,
      )
    })
    assert.deepEqual(log, ['inbox:team-a'])
    if (change === 'account') same = false
    if (change === 'team') open = 'team-b'
    const card = dom.document.createElement('article')

    card.setAttribute('data-inbox-card', 'tool-approval:w-c1')
    card.setAttribute('tabindex', '-1')
    dom.document.body.append(card)
    await fire(100)
    assert.equal(dom.document.activeElement === card, change === 'none', change)
    assert.equal(card.classList.contains('ring-line-focus'), change === 'none', change)
  }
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

test('an approval the Inbox does not have, after one more listing, only says so', async () => {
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
  assert.deepEqual(log, [])
  assert.equal(locates.at(-1), null)
  assert.deepEqual(toasts, [APPROVAL_GONE])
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

test('a listing that never arrives only says so after the wait', async () => {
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
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [QUESTION_GONE])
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

test('an approval of the same call in another conversation is not the row opened', async () => {
  reset()
  rows = [{ ...approvalRow('c1'), conversation: { sessionId: 'elsewhere' } } as never]
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  assert.deepEqual(opened, [])
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [APPROVAL_GONE])
})

test('a reading that never ends does not hold the click: the deadline decides', async () => {
  reset()
  rows = null
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers })

  await mountHost(timers, () => new Promise(() => {}))
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  await fire(6000)
  assert.deepEqual(log, [])
  await fire(10000)
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [QUESTION_GONE])
})

test('under StrictMode the click is still answered after the reading, with the notice', async () => {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers })
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(NotificationTargetHost, { timers, refetch: async () => {} }),
      ),
    ),
  )
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [APPROVAL_GONE])
})

test('access gone with the row still cached: nothing opens, nothing is kept, a neutral notice', async () => {
  reset()
  rows = [approvalRow('c1')]
  const { timers, fire } = fakeTimers()
  const { value, log, locates } = deps({ timers, ...denied })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  assert.deepEqual(opened, [])
  assert.deepEqual(log, [])
  assert.deepEqual(locates, [null])
  assert.deepEqual(toasts, [FOREIGN])
})

test('with no access a transcript target or a mention opens nothing either', async () => {
  reset()
  const { value, log, locates } = deps(denied)

  openNotificationTarget(
    { sessionId: 's', teamId: TEAM, target: { kind: 'reply', messageId: 'm1' } },
    value,
  )
  openNotificationTarget(
    { sessionId: 'c', teamId: TEAM, target: { kind: 'mention', messageId: 'p1' } },
    value,
  )
  await flush()
  assert.deepEqual(log, [])
  assert.ok(locates.every((locate) => locate === null))
})

test('the card is missing and access is gone: the conversation is not the fallback', async () => {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  const { value, log } = deps({ timers, ...denied })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  assert.deepEqual(log, [])
})

test('access is asked of the conversation and team the click names, before anything else', async () => {
  reset()
  const asked: string[] = []
  const { value, log } = deps({
    confirmAccess: async (sessionId, teamId) => {
      asked.push(`${sessionId}:${teamId}`)
      assert.deepEqual(log, [])

      return true
    },
  })

  openNotificationTarget(
    { sessionId: 's9', teamId: TEAM, target: { kind: 'reply', messageId: 'm1' } },
    value,
  )
  await flush()
  assert.deepEqual(asked, ['s9:team-a'])
  assert.deepEqual(log, ['open:s9:team-a'])
})

test('a click answered after a newer one is dropped, even when its access is confirmed', async () => {
  reset()
  let release: (allowed: boolean) => void = () => {}
  const slow = new Promise<boolean>((resolve) => {
    release = resolve
  })
  const { value, log } = deps({
    confirmAccess: (id) => (id === 'old' ? slow : Promise.resolve(true)),
  })

  openNotificationTarget(
    { sessionId: 'old', teamId: TEAM, target: { kind: 'reply', messageId: 'a' } },
    value,
  )
  openNotificationTarget(
    { sessionId: 'new', teamId: TEAM, target: { kind: 'reply', messageId: 'b' } },
    value,
  )
  release(true)
  await flush()
  assert.deepEqual(log, ['open:new:team-a'])
})

test('a click is for this window only when raised for its own account', () => {
  const click = { sessionId: 's', clickSeq: 3, owner: 'u1@https://api.example.test' }

  assert.equal(isForThisAccount(click, 'u1@https://api.example.test'), true)
  assert.equal(isForThisAccount(click, 'u2@https://api.example.test'), false)
  assert.equal(isForThisAccount(click, 'u1@https://other.example.test'), false)
  assert.equal(isForThisAccount(click, null), false)
  assert.equal(
    isForThisAccount({ ...click, owner: undefined }, 'u1@https://api.example.test'),
    false,
  )
  assert.equal(isForThisAccount({ ...click, owner: 7 }, 'u1@https://api.example.test'), false)
  // The dock names no click order and is not judged.
  assert.equal(isForThisAccount({ sessionId: 's' }, null), true)
})

/** Allowed on the first ask, then the answers given in order: access that changes mid-wait. */
function accessAnswers(...later: boolean[]) {
  const asked: string[] = []
  const confirmAccess = async (sessionId: string, teamId: string) => {
    asked.push(`${sessionId}:${teamId}`)

    return asked.length === 1 ? true : (later[asked.length - 2] ?? true)
  }

  return { asked, confirmAccess }
}

test('a row there at once is shown on the first answer, with no second ask', async () => {
  reset()
  rows = [approvalRow('c1')]
  const { timers } = fakeTimers()
  const access = accessAnswers()
  const { value } = deps({ timers, confirmAccess: access.confirmAccess })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  await act(async () => {})
  assert.deepEqual(opened, [{ teamId: TEAM, id: 'tool-approval:w-c1' }])
  assert.deepEqual(access.asked, ['sess-1:team-a'])
})

test('access revoked while the Inbox was awaited: the late row is not shown', async () => {
  reset()
  rows = null
  const { timers, fire } = fakeTimers()
  const access = accessAnswers(false)
  const { value, log } = deps({ timers, confirmAccess: access.confirmAccess })
  const { root } = await mountHost(timers)

  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  rows = [approvalRow('c1')]
  await act(() => root.render(createElement(NotificationTargetHost, { timers })))
  await act(async () => {})
  assert.deepEqual(access.asked, ['sess-1:team-a', 'sess-1:team-a'])
  assert.deepEqual(opened, [])
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [FOREIGN])
  await fire(6000)
  assert.deepEqual(opened, [])
})

test('access revoked while the Inbox was awaited: the conversation is not the fallback', async () => {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  const access = accessAnswers(false)
  const { value, log, locates } = deps({ timers, confirmAccess: access.confirmAccess })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'approval', toolCallId: 'c1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  await act(async () => {})
  assert.equal(access.asked.length, 2)
  assert.deepEqual(log, [])
  assert.deepEqual(locates, [null])
  assert.deepEqual(toasts, [FOREIGN])
})

test('the card is missing and access still holds after the wait: only the notice shows', async () => {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  const access = accessAnswers(true)
  const { value, log } = deps({ timers, confirmAccess: access.confirmAccess })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  await act(async () => {})
  assert.equal(access.asked.length, 2)
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [QUESTION_GONE])
})

async function awaitedInbox(over: Partial<OpenTargetDeps>, change: () => void) {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  const access = accessAnswers()
  const { value, log } = deps({ timers, confirmAccess: access.confirmAccess, ...over })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  change()
  await act(async () => {})
  await fire(0)
  await act(async () => {})

  return { access, log }
}

test('the account changed while the Inbox was awaited: the second ask is read, and nothing shows', async () => {
  let same = true
  const { access, log } = await awaitedInbox({ stillAllowed: () => same }, () => {
    same = false
  })

  assert.equal(access.asked.length, 2)
  assert.deepEqual(log, [])
  assert.deepEqual(opened, [])
  assert.deepEqual(toasts, [])
})

test('the open team changed while the Inbox was awaited: only the neutral note shows', async () => {
  let open = TEAM
  const { access, log } = await awaitedInbox({ currentTeamId: () => open }, () => {
    open = 'team-b'
  })

  assert.equal(access.asked.length, 2)
  assert.deepEqual(log, [])
  assert.deepEqual(opened, [])
  assert.deepEqual(toasts, [FOREIGN])
})

test('the account changing during the second ask drops the card notice too', async () => {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  let same = true
  let calls = 0
  const { value, log } = deps({
    timers,
    stillAllowed: () => same,
    confirmAccess: async () => {
      calls += 1
      if (calls === 2) same = false

      return true
    },
  })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  await act(async () => {})
  assert.equal(calls, 2)
  assert.deepEqual(log, [])
  assert.deepEqual(toasts, [])
})

test('a newer click during the second ask drops the older one', async () => {
  reset()
  rows = []
  const { timers, fire } = fakeTimers()
  let release: (ok: boolean) => void = () => {}
  const asked: string[] = []
  const { value, log } = deps({
    timers,
    confirmAccess: (sessionId) => {
      asked.push(sessionId)
      if (asked.length === 2)
        return new Promise<boolean>((resolve) => {
          release = resolve
        })

      return Promise.resolve(sessionId !== 'other')
    },
  })

  await mountHost(timers)
  await act(async () => {
    openNotificationTarget(
      { sessionId: 'sess-1', teamId: TEAM, target: { kind: 'question', toolCallId: 'q1' } },
      value,
    )
  })
  await act(async () => {})
  await fire(0)
  await act(async () => {
    openNotificationTarget({ sessionId: 'other', teamId: TEAM }, value)
  })
  await act(async () => release(true))
  assert.deepEqual(log, [])
})
