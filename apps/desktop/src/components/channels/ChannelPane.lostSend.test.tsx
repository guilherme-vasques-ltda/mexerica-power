// A message that fails after its chat was left comes back to that chat's box: the real pane and
// composer, with only the server's answers played.
import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, StrictMode } from 'react'

import type { AgentConversation } from '../../api'
import type { UserInfo } from '../../types'

type Request = {
  args: unknown[]
  reject: (error: Error) => void
  resolve: (answer: unknown) => void
}

const dom = new Window({ url: 'https://chat.test/' })
const posts: Request[] = []
const uploads: Request[] = []
const bot = { id: 'bot', name: 'Test Bot' }
const botChat = { sessionId: 'bot-chat', faces: [{ ...bot, agent: true }] }
/** A request the test answers when it wants to. */
const played =
  (requests: Request[]) =>
  (...args: unknown[]) =>
    new Promise((resolve, reject) => requests.push({ args, reject, resolve }))
const calls: Record<string, unknown> = {
  agentPostChannelMessage: played(posts),
  fileTransferUpload: played(uploads),
  attachmentDirectoryPaths: () => Promise.resolve([]),
  agentListConversations: (_team: string, options?: { kind?: string }) =>
    Promise.resolve({
      conversations: options?.kind === 'channel' ? [botChat] : [],
      nextCursor: null,
    }),
}
const pending = () =>
  new Promise<never>(() => {
    /* Any other request stays unanswered. */
  })

Object.assign(dom, {
  api: new Proxy({}, { get: (_target, key) => calls[String(key)] ?? pending }),
})
Object.defineProperty(dom.HTMLElement.prototype, 'offsetWidth', { get: () => 1200 })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
mock.module('../agent/panel/useVoiceDictation', () => ({
  useVoiceDictation: () => ({ available: false, phase: { kind: 'idle' }, start: () => undefined }),
}))

const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { useAskBot } = await import('../../dashboards/useAskBot')
const { ChannelPane } = await import('./ChannelPane')
const { nameChip } = await import('../agent/panel/composerMentionChips')
const { claimComposerDrafts, composerDraftKey, saveComposerDraft } =
  await import('../agent/panel/composerDrafts')
const { insertTextIntoEditor, readEditorText } = await import('../agent/panel/composerSerialize')
const { seedChannelComposer } = await import('./channelSeed')
const { followDraft } = await import('../../mexerica/drive/draftKept')
const { createRoot } = await import('react-dom/client')

const question = {
  id: 'question',
  role: 'user',
  parts: [{ type: 'text', text: 'Which day works?' }],
  createdAt: '2026-01-01T00:00:00.000Z',
  metadata: {
    version: 1,
    sender: { type: 'user', id: 'mei', displayName: 'Mei' },
    source: 'nuphos',
    sentAt: '2026-01-01T00:00:00.000Z',
  },
}

let person = 'me'
let close = () => Promise.resolve()

afterEach(() => close())

/** Panes side by side, each with its own chat, as the workspace shows them. */
async function workspace(...open: string[]) {
  posts.length = 0
  uploads.length = 0
  person = 'me'
  localStorage.clear()
  claimComposerDrafts('me')
  for (const chat of ['a', 'b', botChat.sessionId])
    queryClient.setQueryData(queryKeys.channel('team', chat), {
      detail: {
        sessionId: chat,
        kind: 'channel',
        group: chat === botChat.sessionId ? undefined : true,
        title: chat,
        isOwner: true,
        faces: chat === botChat.sessionId ? botChat.faces : [],
        messages: [question],
      },
      agents: [],
      revision: '1',
    })
  queryClient.setQueryData<AgentConversation[]>(queryKeys.agentSessions('team'), [])
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const opened: string[] = []
  let ask: ReturnType<typeof useAskBot>['ask'] | undefined

  function DashboardAction() {
    ask = useAskBot('team', 'dashboard', (id) => opened.push(id)).ask

    return null
  }
  // The composer takes what waits for it one frame at a time.
  const settle = async () => {
    for (let frame = 0; frame < 6; frame += 1)
      await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  }
  const show = async (...chats: string[]) => {
    await act(async () =>
      root.render(
        <StrictMode>
          <QueryClientProvider client={queryClient}>
            {open.includes(botChat.sessionId) && <DashboardAction />}
            {chats.map((chat, pane) => (
              <section key={String(pane)}>
                <ChannelPane
                  key={chat}
                  teamId="team"
                  channelId={chat}
                  user={{ id: person, name: 'Me' } as UserInfo}
                  dockOpen={false}
                  onOpenSession={() => undefined}
                />
              </section>
            ))}
          </QueryClientProvider>
        </StrictMode>,
      ),
    )
    await settle()
  }
  const find = <E extends HTMLElement>(label: string, pane = 0) =>
    host.querySelectorAll('section')[pane].querySelector<E>(`[aria-label="${label}"]`)
  const box = (pane = 0) => {
    const editor = find<HTMLDivElement>('Message', pane)

    assert.ok(editor, 'the chat has a message box')

    return editor
  }
  const click = async (label: string, pane = 0) => {
    const button = find<HTMLButtonElement>(label, pane)

    assert.ok(button && !button.disabled, `${label} can be pressed`)
    await act(async () => button.click())
  }
  const edit = (change: () => void, pane = 0) =>
    act(async () => {
      change()
      box(pane).dispatchEvent(new Event('input', { bubbles: true }))
    })

  close = async () => {
    await act(async () => root.unmount())
    host.remove()
    queryClient.clear()
  }
  await show(...open)

  return {
    show,
    askAboutPanels: async (...prompts: string[]) => {
      const askBot = ask

      assert.ok(askBot)
      await act(async () => {
        for (const prompt of prompts) askBot(bot, prompt)
      })
      assert.deepEqual(
        opened,
        prompts.map(() => botChat.sessionId),
      )
      await show(botChat.sessionId)
    },
    /** How many times the chats on screen show it. */
    shown: (text: string) => host.textContent.split(text).length - 1,
    has: (label: string) => find(label) !== null,
    text: (pane = 0) => readEditorText(box(pane)),
    type: (text: string, pane = 0) =>
      edit(() => insertTextIntoEditor(box(pane), text, { appendToEnd: true }), pane),
    mention: (id: string, name: string) => edit(() => box().append(nameChip(name, id), ' ')),
    reply: () => click('Reply'),
    send: (pane = 0) => click('Send', pane),
    fail: async (...requests: Request[]) => {
      await act(async () => {
        for (const { reject } of requests) reject(new Error('fetch failed'))
      })
      await settle()
    },
  }
}

/** Opens chat a and sends a message with a file, which stays uploading. */
async function withFile(app: Awaited<ReturnType<typeof workspace>>) {
  saveComposerDraft(composerDraftKey('team', 'a'), {
    text: 'Here is the contract',
    filePaths: ['/contract.pdf'],
    folderPaths: [],
  })
  await app.show('a')
  await app.send()
}

test('a message that fails after its chat was left comes back to that chat, once', async () => {
  const app = await workspace('a')

  await app.type('Ship it on Friday')
  await app.send()
  await app.show('b')
  await app.fail(posts[0])
  assert.equal(app.text(), '', 'the chat on screen is not the one it was written in')
  await app.show('a')
  assert.equal(app.text(), 'Ship it on Friday')
  await app.show('b')
  await app.show('a')
  assert.equal(app.text(), 'Ship it on Friday')
})

test('files come back when their upload fails', async () => {
  const app = await workspace('b')

  saveComposerDraft(composerDraftKey('team', 'a'), {
    text: '',
    filePaths: ['/plan.txt', '/map.txt'],
    folderPaths: [],
  })
  await app.show('a')
  await app.send()
  await app.show('b')
  await app.fail(uploads[0])
  await app.show('a')
  assert.ok(app.has('Remove file plan.txt'))
  assert.ok(app.has('Remove file map.txt'))
})

test('sent again unchanged, it is the same post, with the same mention and reply', async () => {
  const app = await workspace('a')

  await app.reply()
  await app.type('Friday, ')
  await app.mention('mei', 'Mei')
  await app.send()
  await app.show('b')
  // The server may have kept the message: only its answer is known to be lost.
  await app.fail(posts[0])
  await app.show('a')
  assert.ok(app.has('Cancel reply'), 'it still answers the message it quoted')
  await app.send()
  const [, , , id, , mentions, reply] = posts[0].args

  assert.deepEqual([mentions, reply], [['mei'], 'question'])
  assert.deepEqual(posts[1].args.slice(3), [id, undefined, mentions, reply])
})

for (const left of [true, false])
  test(`messages that fail together all come back to ${left ? 'a left' : 'an open'} chat`, async () => {
    const app = await workspace('a')

    for (const text of ['one', 'two', 'three']) {
      await app.type(text)
      await app.send()
    }
    if (left) await app.show('b')
    await app.fail(...posts)
    if (left) await app.show('a')
    assert.deepEqual(app.text().split(/\s/), ['one', 'two', 'three'])
  })

test('what was typed since stays, and what failed follows it', async () => {
  const app = await workspace('a')

  await app.type('First')
  await app.send()
  await app.type('A new thought')
  await app.show('b')
  await app.fail(posts[0])
  await app.show('a')
  assert.equal(app.text(), 'A new thought First')
})

test('asking a Bot about panels keeps failed sends and questions in order without posting again', async () => {
  const app = await workspace(botChat.sessionId)
  const messages = ['First message', 'Second message']
  const prompts = ['About the errors panel:', 'About the traffic panel:']

  for (const text of messages) {
    await app.type(text)
    await app.send()
  }
  assert.equal(posts.length, 2)
  await app.show('b')
  await app.fail(...posts)
  assert.equal(app.text(), '')
  await app.askAboutPanels(...prompts)
  const expected = [...messages, ...prompts].join(' ')

  assert.equal(app.text(), expected)
  await app.show('b')
  await app.show(botChat.sessionId)
  assert.equal(app.text(), expected)
  assert.equal(posts.length, 2)
})

test('it comes back to a chat opened again before it failed', async () => {
  const app = await workspace('a')

  await app.type('Still on its way')
  await app.send()
  await app.show('b')
  await app.show('a')
  await app.fail(posts[0])
  assert.equal(app.text(), 'Still on its way')
})

test('with one chat in two panes, it comes back to the pane it was sent from', async () => {
  const app = await workspace('a', 'a')

  await app.type('From the second pane', 1)
  await app.send(1)
  await app.fail(posts[0])
  assert.deepEqual([app.text(0), app.text(1)], ['', 'From the second pane'])
})

test('a message whose file still uploads is on screen again when its chat is opened again', async () => {
  const app = await workspace('b')

  await withFile(app)
  await app.show('b')
  assert.equal(app.shown('Here is the contract'), 0, 'never in another chat')
  await app.show('a')
  assert.equal(app.shown('Here is the contract'), 1)
  assert.equal(app.text(), '')
  // The upload ends in failure: only the message box has it.
  await app.fail(uploads[0])
  assert.equal(app.shown('Here is the contract'), 1)
  assert.equal(app.text(), 'Here is the contract')
  await app.show('b')
  await app.show('a')
  assert.equal(app.text(), 'Here is the contract')
  assert.ok(app.has('Remove file contract.pdf'))
})

test('opened again, the chat shows it once from the upload to the stored message', async () => {
  const app = await workspace('b')

  await withFile(app)
  await app.show('b')
  await app.show('a')
  await act(async () => uploads[0].resolve({ groupId: 'group', files: [] }))
  assert.equal(app.shown('Here is the contract'), 1)
  await act(async () => posts[0].resolve({}))
  assert.equal(app.shown('Here is the contract'), 1, 'taken, and not read yet')
  await act(async () =>
    queryClient.setQueryData(queryKeys.channel('team', 'a'), (chat: { detail: object }) => ({
      ...chat,
      detail: {
        ...chat.detail,
        messages: [
          question,
          { ...question, id: posts[0].args[3], parts: [{ type: 'text', text: posts[0].args[2] }] },
        ],
      },
    })),
  )
  assert.equal(app.shown('Here is the contract'), 1)
})

test('both panes of one chat show it, and nobody else signed in here does', async () => {
  const app = await workspace('a', 'a')

  await app.type('Ship it on Friday')
  await app.send()
  assert.equal(app.shown('Ship it on Friday'), 2)
  await app.show('b')
  person = 'other'
  await app.show('a')
  assert.equal(app.shown('Ship it on Friday'), 0)
  await act(async () => posts[0].resolve({}))
})

test('a message the server took while its chat was closed is the chat’s own to show', async () => {
  const app = await workspace('a')

  await app.type('Ship it on Friday')
  await app.send()
  await app.show('b')
  await act(async () => posts[0].resolve({}))
  // The chat as it is long after: that message is older than the ones it loads.
  await app.show('a')
  assert.equal(app.shown('Ship it on Friday'), 0)
})

test('a text put in the message box is told kept when its draft reaches the disk, not before', async () => {
  const lines =
    '> # Contract\n> \n> **Friday**  5 pm\u00a0<b>x</b> [Image #1]\n> https://chat.test/a?b=1 @Mei\n> ```pasted-text\n> y\n> ```'

  for (const [end, told] of [
    ['short', ['kept']],
    ['x'.repeat(100_001), ['held']],
  ] as const) {
    const app = await workspace('a')
    const text = `${lines}\n> ${end}`
    const heard: string[] = []

    await app.type('Already here')
    await act(async () =>
      seedChannelComposer('a', text, {
        append: true,
        onConsumed: () =>
          followDraft(
            composerDraftKey('team', 'a'),
            text,
            () => heard.push('kept'),
            () => heard.push('held'),
          ),
      }),
    )
    await app.show('a')
    assert.ok(app.text().endsWith(end))
    assert.deepEqual(heard, [])
    // Leaving the chat saves its draft at once.
    await app.show('b')
    assert.deepEqual(heard, told)
    await close()
  }
  close = () => Promise.resolve()
})
