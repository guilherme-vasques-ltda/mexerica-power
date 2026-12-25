// A message that fails after its chat was left comes back to that chat's box: the real pane and
// composer, with only the server's answers played.
import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, StrictMode } from 'react'

import type { AgentConversation } from '../../api'
import type { UserInfo } from '../../types'

type Request = { args: unknown[]; reject: (error: Error) => void }

const dom = new Window({ url: 'https://chat.test/' })
const posts: Request[] = []
const uploads: Request[] = []
/** A request the test answers when it wants to. */
const played =
  (requests: Request[]) =>
  (...args: unknown[]) =>
    new Promise((_resolve, reject) => requests.push({ args, reject }))
const calls: Record<string, unknown> = {
  agentPostChannelMessage: played(posts),
  fileTransferUpload: played(uploads),
  attachmentDirectoryPaths: () => Promise.resolve([]),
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
const { ChannelPane } = await import('./ChannelPane')
const { nameChip } = await import('../agent/panel/composerMentionChips')
const { claimComposerDrafts, composerDraftKey, saveComposerDraft } =
  await import('../agent/panel/composerDrafts')
const { insertTextIntoEditor, readEditorText } = await import('../agent/panel/composerSerialize')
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

let close = () => Promise.resolve()

afterEach(() => close())

/** Panes side by side, each with its own chat, as the workspace shows them. */
async function workspace(...open: string[]) {
  posts.length = 0
  uploads.length = 0
  localStorage.clear()
  claimComposerDrafts('me')
  for (const chat of ['a', 'b'])
    queryClient.setQueryData(queryKeys.channel('team', chat), {
      detail: {
        sessionId: chat,
        kind: 'channel',
        group: true,
        title: chat,
        isOwner: true,
        faces: [],
        messages: [question],
      },
      agents: [],
      revision: '1',
    })
  queryClient.setQueryData<AgentConversation[]>(queryKeys.agentSessions('team'), [])
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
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
            {chats.map((chat, pane) => (
              <section key={String(pane)}>
                <ChannelPane
                  key={chat}
                  teamId="team"
                  channelId={chat}
                  user={{ id: 'me', name: 'Me' } as UserInfo}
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
