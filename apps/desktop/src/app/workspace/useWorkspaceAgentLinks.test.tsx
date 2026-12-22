import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'

import {
  currentNotificationLocate as peek,
  setNotificationLocate,
} from '../../mexerica/notification-target/locateStore'

import type { AgentChatDeepLinkPayload, AgentFocusSessionPayload } from '../../api'
import type { AgentPromptSeed } from '../../app/workspaceTabState'

const TEAM = '0123456789abcdef01234567'

/** The pane's deep-link handler over `store`, with the prompts it queued. */
let clicks = 5_000_000
let accessible = true
let teamsReady = true
const OWNER = 'u1@https://api.example.test'

async function withDeepLink(
  run: (args: {
    deepLink: (payload: AgentChatDeepLinkPayload) => Promise<void>
    focus: (payload: AgentFocusSessionPayload) => Promise<void>
    opened: string[]
    locates: unknown[]
    store: Awaited<ReturnType<typeof makeStore>>
    queue: AgentPromptSeed[]
  }) => Promise<void>,
) {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  let deepLink: ((payload: AgentChatDeepLinkPayload) => void) | undefined
  let focus: ((payload: AgentFocusSessionPayload) => void) | undefined
  const opened: string[] = []
  const locates: unknown[] = []
  const api = new Proxy(
    {},
    {
      get: (_target, name: string) =>
        name === 'onAgentChatDeepLink'
          ? (cb: (payload: AgentChatDeepLinkPayload) => void) => {
              deepLink = cb

              return () => {}
            }
          : name === 'onAgentFocusSession'
            ? (cb: (payload: AgentFocusSessionPayload) => void) => {
                focus = cb

                return () => {}
              }
            : name === 'agentGetConversation'
              ? async (sessionId: string, teamId: string) => {
                  if (!accessible) throw new Error('forbidden')

                  return { sessionId, teamId, messages: [] }
                }
              : name === 'apiUrlSync'
                ? () => 'https://api.example.test'
                : name.startsWith('on')
                  ? () => () => {}
                  : () => new Promise(() => {}),
    },
  )

  Object.assign(dom, { api })
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (cb: FrameRequestCallback) =>
      setTimeout(() => cb(0), 0) as unknown as number,
    cancelAnimationFrame: (id: number) => clearTimeout(id),
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { useWorkspaceAgentLinks } = await import('./useWorkspaceAgentLinks')
  const store = await makeStore()
  const queue: AgentPromptSeed[] = []
  const { PromptLinkDraftPromptHost } = await import('../../mexerica/prompt-link/draftPrompt')
  const Pane = () => {
    useWorkspaceAgentLinks({
      user: { id: 'u1' },
      workspaceStore: store,
      workspaceActions: store.actions,
      chatPromptNonceRef: { current: 0 },
      enqueueChatPrompt: (seed: AgentPromptSeed) => queue.push(seed),
      openConversationInNewTab: (sessionId: string) => void opened.push(sessionId),
      teams: [{ id: TEAM }],
      teamsLoaded: teamsReady,
      setAuditChatLocate: (locate: unknown) => void locates.push(locate),
    } as never)

    return <PromptLinkDraftPromptHost />
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(createElement(Pane))
    })
    await run({
      deepLink: (payload) =>
        act(async () => {
          deepLink?.(payload)
        }),
      focus: (payload) =>
        act(async () => {
          clicks += 1
          focus?.({ clickSeq: clicks, owner: OWNER, ...payload })
        }),
      opened,
      locates,
      store,
      queue,
    })
  } finally {
    await act(async () => {
      root.unmount()
    })
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

async function makeStore() {
  const { createWorkspaceState } = await import('./store/workspaceState')
  const { createWorkspaceStore } = await import('./store/workspaceStore')

  return createWorkspaceStore({
    ...createWorkspaceState(),
    teamsKnown: true,
    teamScope: { kind: 'team', teamId: TEAM },
  })
}

/**
 * The real main-process notification, with a fake Notification and window, to the real handler
 * the pane registers for `agent:focus-session`. The payload makes the trip as the main process
 * sent it, copied the way IPC copies it.
 */
async function throughTheChannel() {
  const { EventEmitter } = await import('node:events')
  const shown: InstanceType<typeof EventEmitter>[] = []
  const sent: { channel: string; payload: unknown }[] = []
  let account = 'u1@https://api.example.test'
  const parent = {
    isFocused: () => false,
    isDestroyed: () => false,
    isMinimized: () => false,
    isVisible: () => true,
    restore: () => {},
    show: () => {},
    focus: () => {},
    webContents: {
      isDestroyed: () => false,
      send: (channel: string, payload: unknown) =>
        void sent.push({ channel, payload: structuredClone(payload) }),
    },
  }

  class FakeNotification extends EventEmitter {
    static readonly isSupported = () => true
    show() {
      shown.push(this)
    }
  }
  mock.module('electron', () => ({
    BrowserWindow: { getAllWindows: () => [parent], getFocusedWindow: () => null },
    Notification: FakeNotification,
  }))
  mock.module('../../../electron/auth-session.ts', () => ({
    authSession: {
      context: () => ({
        token: 't',
        userId: account.split('@')[0],
        api: 'https://api.example.test',
      }),
    },
  }))
  mock.module('../../../electron/main/account-for-link.ts', () => ({
    openAsAccount: async () => {},
  }))
  mock.module('../../../electron/main/deep-links.ts', () => ({ openAppPath: async () => {} }))
  const { notifyAgentStopped, notifyMention } = await import('../../../electron/agent/notify.ts')

  return {
    stopped: (target: unknown, owner: unknown = 'u1@https://api.example.test') =>
      notifyAgentStopped({
        title: 'Done',
        body: 'ok',
        sessionId: 'sess-1',
        teamId: TEAM,
        target,
        owner,
        parentWindow: parent as never,
      }),
    mention: (messageId: string) =>
      notifyMention({
        messageId,
        title: 'Ana mentioned you',
        body: 'hi',
        sessionId: 'chan-1',
        teamId: TEAM,
        owner: 'u1@https://api.example.test',
        parentWindow: parent as never,
      }),
    click: () => {
      shown.at(-1)?.emit('click')
    },
    switchTo: (next: string) => {
      account = next
    },
    sent,
  }
}

test('a notification the main process raised reaches the pane with its target, account and click order', async () => {
  const { stopped, mention, click, sent } = await throughTheChannel()

  await withDeepLink(async ({ focus, opened }) => {
    const deliver = async () => {
      const payload = sent.at(-1)?.payload as AgentFocusSessionPayload

      assert.equal(sent.at(-1)?.channel, 'agent:focus-session')
      assert.equal(payload.owner, OWNER)
      assert.ok(typeof payload.clickSeq === 'number')
      await focus(payload)
      await new Promise((resolve) => setTimeout(resolve, 20))

      return payload
    }

    stopped({ kind: 'reply', messageId: 'm1' })
    click()
    const reply = await deliver()

    assert.deepEqual(reply.target, { kind: 'reply', messageId: 'm1' })
    assert.deepEqual(opened, ['sess-1'])
    assert.deepEqual(peek()?.target, { messageId: 'm1' })

    mention('post-9')
    click()
    const mentioned = await deliver()

    assert.deepEqual(mentioned.target, { kind: 'mention', messageId: 'post-9' })
    assert.ok(Number(mentioned.clickSeq) > Number(reply.clickSeq))

    stopped(undefined)
    click()
    await deliver()
    assert.deepEqual(opened, ['sess-1', 'chan-1', 'sess-1'])
    setNotificationLocate(null)
  })
})

test('a notification with a target this app could not write is refused all the way; one with none opens', async () => {
  const { stopped, click, sent } = await throughTheChannel()

  await withDeepLink(async ({ focus, opened }) => {
    for (const target of [{ kind: 'bogus' }, { kind: 'reply', messageId: 'a b' }, undefined]) {
      sent.length = 0
      stopped(target)
      click()
      for (const item of sent) await focus(item.payload as AgentFocusSessionPayload)
      await new Promise((resolve) => setTimeout(resolve, 20))
      assert.deepEqual(opened, target ? [] : ['sess-1'])
    }
  })
})

test('a notification raised for another account never reaches the pane, nor opens anything', async () => {
  const { stopped, click, switchTo, sent } = await throughTheChannel()

  await withDeepLink(async ({ focus, opened }) => {
    stopped({ kind: 'reply', messageId: 'm1' }, 'u2@https://api.example.test')
    click()
    stopped({ kind: 'reply', messageId: 'm1' })
    switchTo('u2@https://api.example.test')
    click()
    assert.deepEqual(sent, [])
    for (const item of sent) await focus(item.payload as AgentFocusSessionPayload)
    assert.deepEqual(opened, [])
  })
})

test('a click that reaches a pane in another account than the one it names opens nothing', async () => {
  const { stopped, click, sent } = await throughTheChannel()

  await withDeepLink(async ({ focus, opened }) => {
    stopped({ kind: 'reply', messageId: 'm1' })
    click()
    const payload = sent.at(-1)?.payload as AgentFocusSessionPayload

    await focus({ ...payload, owner: 'u2@https://api.example.test' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual(opened, [])
  })
})

// #3012: a deep link that opens a new task with a prompt, arriving while the
// sidebar is on the Bots page, left the prompt behind the New Bot screen.
test('a chat deep link switches the sidebar to Tasks, where its prompt waits', async () => {
  const { setSidebarMode, sidebarMode } = await import('../../components/sidebar/sidebarModeStore')

  await withDeepLink(async ({ deepLink, queue }) => {
    setSidebarMode(TEAM, 0)
    await deepLink({ prompt: 'Look at this log.' } as AgentChatDeepLinkPayload)

    assert.equal(sidebarMode(TEAM, 0), 1)
    assert.deepEqual(
      queue.map((seed) => [seed.text, seed.newChat]),
      [['Look at this log.', true]],
    )
  })
})

test('a chat deep link leaves its prompt and files in the composer for the user to send', async () => {
  await withDeepLink(async ({ deepLink, queue }) => {
    await deepLink({
      prompt: 'Look at this log.',
      files: ['/repo/error.log'],
      autoSend: true,
    } as AgentChatDeepLinkPayload)

    assert.equal(queue.length, 1)
    assert.ok(!queue[0].autoSend)
    assert.deepEqual(queue[0].filePaths, ['/repo/error.log'])
  })
})

// #4558: reopening that chat from its own team would take the app back to the link's team.
test("a chat deep link into another team goes there on a new chat, not in the chat's dock", async () => {
  const { selectBucket, selectScope, sessionKeyOf } = await import('./store/workspaceState')
  const other = '0123456789abcdef01234568'
  const sessionId = '11111111-2222-4333-8444-555555555555'

  await withDeepLink(async ({ deepLink, store }) => {
    store.actions.selectSession(sessionId, { teamId: TEAM })
    await deepLink({ prompt: 'Look.', teamId: other } as AgentChatDeepLinkPayload)
    const state = store.getState()

    assert.equal(state.sessionId, null)
    assert.equal(selectScope(state)?.teamId, other)
    assert.deepEqual(selectBucket(state, sessionKeyOf(sessionId)).tabs, [])
  })
})

// #4558: a chat link into the team on screen still opens its new chat with the prompt there.
test('a chat deep link into the team on screen opens its new chat there', async () => {
  const { selectScope } = await import('./store/workspaceState')

  await withDeepLink(async ({ deepLink, store, queue }) => {
    await deepLink({ prompt: 'Look.', teamId: TEAM } as AgentChatDeepLinkPayload)

    assert.equal(selectScope(store.getState())?.teamId, TEAM)
    assert.deepEqual(
      queue.map((seed) => [seed.text, seed.newChat]),
      [['Look.', true]],
    )
  })
})

test('asks before replacing an existing draft and keeps autoSend off', async () => {
  const { claimComposerDrafts, newChatDraftKey, saveComposerDraft } =
    await import('../../components/agent/panel/composerDrafts')

  await withDeepLink(async ({ deepLink, queue }) => {
    const { act } = await import('react')

    globalThis.localStorage.clear()
    claimComposerDrafts('u1')
    saveComposerDraft(newChatDraftKey(TEAM, 'primary'), {
      text: 'old draft',
      filePaths: [],
      folderPaths: [],
    })
    await deepLink({ prompt: 'New request.' } as AgentChatDeepLinkPayload)
    assert.equal(queue.length, 0)
    const buttons = [...document.querySelectorAll('button')]
    const replace = buttons.find((button) => button.textContent?.includes('Replace draft'))

    assert.ok(replace)
    await act(async () => {
      replace.click()
    })
    assert.equal(queue.length, 1)
    assert.equal(queue[0].replace, true)
    assert.ok(!queue[0].autoSend)
    assert.equal(queue[0].newChat, true)
    globalThis.localStorage.clear()
  })
})

test('cancelling the draft question queues nothing', async () => {
  const { claimComposerDrafts, newChatDraftKey, saveComposerDraft } =
    await import('../../components/agent/panel/composerDrafts')

  await withDeepLink(async ({ deepLink, queue }) => {
    const { act } = await import('react')

    globalThis.localStorage.clear()
    claimComposerDrafts('u1')
    saveComposerDraft(newChatDraftKey(TEAM, 'primary'), {
      text: 'old draft',
      filePaths: [],
      folderPaths: [],
    })
    await deepLink({ prompt: 'New request.' } as AgentChatDeepLinkPayload)
    const cancel = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Cancel',
    )

    assert.ok(cancel)
    await act(async () => {
      cancel.click()
    })
    assert.equal(queue.length, 0)
    globalThis.localStorage.clear()
  })
})

test('warns discreetly when invisible characters were removed', async () => {
  const { toast } = await import('../../components/ui/toast')
  const original = toast.info
  const calls: unknown[] = []

  toast.info = ((...args: unknown[]) => {
    calls.push(args)

    return ''
  }) as typeof toast.info
  try {
    await withDeepLink(async ({ deepLink, queue }) => {
      await deepLink({
        prompt: 'Clean prompt.',
        files: [],
        strippedInvisible: true,
      } as AgentChatDeepLinkPayload)
      assert.equal(queue.length, 1)
      assert.ok(!queue[0].autoSend)
      assert.ok(
        calls.some((args) => String((args as unknown[])[0]).includes('invisible characters')),
      )
    })
  } finally {
    toast.info = original
  }
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

test('a notification click without a target opens its conversation after the checks', async () => {
  await withDeepLink(async ({ focus, opened }) => {
    await focus({ sessionId: 'sess-1', teamId: TEAM })
    await settle()

    assert.deepEqual(opened, ['sess-1'])
  })
})

test('a notification click with a target this app did not write is refused, not opened the old way', async () => {
  await withDeepLink(async ({ focus, opened }) => {
    await focus({ sessionId: 'sess-2', teamId: TEAM, target: { kind: 'bogus' } })
    await settle()

    assert.deepEqual(opened, [])
  })
})

test('a notification click before the account’s teams are known is refused, not kept', async () => {
  teamsReady = false
  try {
    await withDeepLink(async ({ focus, opened }) => {
      await focus({ sessionId: 'sess-3', teamId: TEAM, target: { kind: 'reply', messageId: 'm1' } })
      await settle()

      assert.deepEqual(opened, [])
    })
  } finally {
    teamsReady = true
  }
})

test('a request with no click order (the dock) still opens the conversation the old way', async () => {
  await withDeepLink(async ({ focus, opened }) => {
    await focus({ sessionId: 'sess-4', teamId: TEAM, clickSeq: undefined, owner: undefined })

    assert.deepEqual(opened, ['sess-4'])
  })
})

test('a click on a transcript target opens the conversation and the dock tab still comes forward', async () => {
  await withDeepLink(async ({ focus, opened, locates, store }) => {
    await focus({
      sessionId: 'sess-1',
      teamId: TEAM,
      dockTab: 'tab-missing',
      target: { kind: 'reply', messageId: 'm1' },
    })

    assert.deepEqual(opened, ['sess-1'])
    assert.equal(locates.at(-1), null)
    assert.deepEqual(peek(), {
      click: peek()?.click,
      sessionId: 'sess-1',
      target: { messageId: 'm1' },
      missingNotice: "We couldn't find that message anymore, so we opened the conversation.",
      stillGo: peek()?.stillGo,
    })
    assert.equal(peek()?.stillGo(), true)
    assert.equal(store.getState().teamScope?.teamId, TEAM)
  })
})

test('a click raised for another account is ignored, not even the conversation opens', async () => {
  setNotificationLocate(null)
  await withDeepLink(async ({ focus, opened, locates }) => {
    await focus({
      sessionId: 'sess-1',
      teamId: TEAM,
      owner: 'u2@https://api.example.test',
      target: { kind: 'reply', messageId: 'm1' },
    })
    await focus({ sessionId: 'sess-2', teamId: TEAM, owner: undefined })

    assert.deepEqual(opened, [])
    assert.deepEqual(locates, [])
    assert.equal(peek(), null)
  })
})

test('a click whose conversation this account can no longer read opens and keeps nothing', async () => {
  setNotificationLocate(null)
  accessible = false
  try {
    await withDeepLink(async ({ focus, opened }) => {
      await focus({ sessionId: 'sess-1', teamId: TEAM, target: { kind: 'reply', messageId: 'm1' } })
      await new Promise((resolve) => setTimeout(resolve, 20))

      assert.deepEqual(opened, [])
      assert.equal(peek(), null)
    })
  } finally {
    accessible = true
  }
})
