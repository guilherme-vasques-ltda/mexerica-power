import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef } from 'react'

const reads = { members: 0, chats: 0 }

mock.module('../../../api.ts', () => ({
  isNetworkError: () => false,
  api: {
    atlasListTeamMembers: async () => {
      reads.members++

      return [{ id: 'u1', name: 'Alice Chen', username: 'alice', email: 'alice@example.test' }]
    },
    agentGetConversationParticipants: async () => ({
      participants: [{ id: 'u1' }, { id: 'u2' }],
    }),
    agentListConversations: async (_teamId: string, options: { scope: string; kind?: string }) => {
      if (options.scope === 'mine' && !options.kind) reads.chats++

      return {
        conversations:
          options.scope === 'mine' && !options.kind
            ? [
                { sessionId: 'here', title: 'This chat', firstMessage: '', lastActiveAt: '' },
                { sessionId: 's1', title: 'Deploy agent', firstMessage: '', lastActiveAt: '' },
              ]
            : [],
      }
    },
  },
}))

// The menu as plain rows: what it is given to show, and nothing else.
mock.module('./composerMentionOptions', () => ({
  MentionPicker: ({ options }: { options: { kind: string; [key: string]: unknown }[] }) =>
    createElement(
      'ul',
      null,
      options.map((option, index) =>
        createElement(
          'li',
          { key: index },
          option.kind === 'member'
            ? (option.member as { name: string }).name
            : option.kind === 'device'
              ? (option.device as { label: string }).label
              : (option.session as { title: string }).title,
        ),
      ),
    ),
}))

mock.module('../../ui/alert-dialog', () => ({ AppAlertDialog: () => null }))
mock.module('../ComputerUseConfirm', () => ({ ComputerUseConfirm: () => null }))
const toasts: string[] = []

mock.module('../../ui/toast', () => ({ toast: { error: (title: string) => toasts.push(title) } }))
mock.module('./ComposerBotMentionMenu', () => ({ ComposerBotMentionMenu: () => null }))

// In short steps: React renders what the reads bring only as each `act` ends.
async function wait(ms: number) {
  for (let left = ms; left > 0; left -= 50)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
}

/** Mounts the composer's @ menu over `scope` and hands `check` a way to type into it. */
type Mentions = ReturnType<typeof import('./useComposerMentions').useComposerMentions>

async function inComposer(
  scope: Parameters<typeof import('./useComposerMentions').useComposerMentions>[2],
  check: (
    type: (text: string) => Promise<string>,
    composer: { editor: HTMLDivElement; mentions: () => Mentions },
  ) => Promise<void>,
) {
  const dom = new Window()
  const values = {
    window: dom,
    navigator: dom.navigator,
    document: dom.document,
    Node: dom.Node,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  // After the window: the query library decides at import whether it runs on a server.
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
  const { useComposerMentions } = await import('./useComposerMentions')
  const { createRoot } = await import('react-dom/client')
  const document = dom.document as unknown as Document
  const container = document.createElement('div')
  const editor = document.createElement('div')

  document.body.append(container, editor)
  const editorRef = createRef<HTMLDivElement>() as { current: HTMLDivElement | null }

  editorRef.current = editor
  let onInput = () => {}
  let latest: Mentions | undefined
  const Probe = () => {
    const mentions = useComposerMentions(editorRef, () => {}, scope, {
      options: { devices: [{ deviceId: 'd1', label: 'Build box', platform: 'linux' }] },
      value: { deviceIds: [] },
      onChange: () => {},
    } as never)

    onInput = mentions.onInput
    latest = mentions

    return mentions.ui
  }
  /** Types `text` into the composer, caret at its end. */
  const type = async (text: string) => {
    editor.textContent = text
    const node = editor.firstChild as Text

    window.getSelection()?.collapse(node, text.length)
    await act(async () => onInput())

    return document.body.textContent ?? ''
  }
  const root = createRoot(container)

  try {
    await act(() =>
      root.render(
        createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Probe)),
      ),
    )
    // The composer reads what the menu offers as it opens, before any @.
    await wait(200)
    await check(type, { editor: editor as unknown as HTMLDivElement, mentions: () => latest! })
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete (globalThis as Record<string, unknown>)[key]
    }
  }
}

test('every @ shows people, computers and chats at once, filtered without another read', async () => {
  await inComposer({ teamId: 'team', sessionId: 'here' }, async (type) => {
    const before = { ...reads }
    // The very render that answers the keystroke has every section.
    const menu = await type('@')

    assert.match(menu, /Alice Chen/)
    assert.match(menu, /Build box/)
    assert.match(menu, /Deploy agent/)
    assert.doesNotMatch(menu, /This chat/, 'the chat being written in is not offered')

    const filtered = await type('@dep')

    assert.match(filtered, /Deploy agent/)
    assert.doesNotMatch(filtered, /Alice Chen/)
    await wait(200)
    assert.deepEqual(reads, before, 'typing reads nothing more')
  })
})

test("a group's own agents are offered, found by name even with an apostrophe", async () => {
  // Another member's Bot: in the group, but not in the viewer's own chats.
  const agents = [{ sessionId: 'b1', title: "Pan's Engineer", ownerId: 'u2' }]

  await inComposer(
    { teamId: 'team', sessionId: 'group', only: { agents, selfId: 'u1' } },
    async (type) => {
      assert.match(await type('@'), /Pan's Engineer/)
      assert.match(await type("@Pan's"), /Pan's Engineer/)
    },
  )
})

// MEP-792: a chip of the group's own Bot wakes it, or only cites it, and the send says which.
const bots = [
  { sessionId: 'b1', title: 'Pesquisa', ownerId: 'u2' },
  { sessionId: 'b2', title: 'Berga', ownerId: 'u2' },
] as never[]
const key = (init: Partial<KeyboardEvent>) =>
  ({
    shiftKey: false,
    altKey: false,
    preventDefault: () => {},
    nativeEvent: { isComposing: false },
    ...init,
  }) as never

test('Alt+Enter cites the group’s Bot, and the send carries it as a citation', async () => {
  await inComposer(
    {
      teamId: 'team',
      sessionId: 'group',
      only: { agents: bots, selfId: 'u1', botMentionModes: true },
    },
    async (type, { editor, mentions }) => {
      await type('@Pes')
      const composing = { ...key({ key: 'Enter', altKey: true }), nativeEvent: { keyCode: 229 } }

      assert.equal(mentions().onKeyDown(composing), false)
      assert.equal(editor.textContent, '@Pes')
      await act(async () => {
        mentions().onKeyDown(key({ key: 'Enter', altKey: true }))
      })
      assert.equal(editor.textContent?.trim(), '@Pesquisa')
      const sent: unknown[] = []

      await act(() => {
        mentions().wrapSend((...args) => {
          sent.push(args[3])

          return true
        })('@Pesquisa', [], undefined, { mode: 'queue', fromEditor: true })
      })
      assert.deepEqual(sent, [
        {
          mode: 'queue',
          botMentions: [{ id: 'b1', displayName: 'Pesquisa', mode: 'reference', start: 0, end: 9 }],
        },
      ])
    },
  )
})

test('a citation is held back from a server that would wake the Bot, and a stale chip too', async () => {
  const { botMentionChip } = await import('./composerBotMentions')

  await inComposer(
    { teamId: 'team', sessionId: 'group', only: { agents: bots, selfId: 'u1' } },
    async (_type, { editor, mentions }) => {
      const calls: unknown[] = []
      const send = mentions().wrapSend((...args) => {
        calls.push(args[3])

        return true
      })

      toasts.length = 0
      editor.replaceChildren(botMentionChip('b1', 'Pesquisa', 'reference'), ' ok')
      assert.equal(send('@Pesquisa ok', [], undefined, { fromEditor: true }), false)
      assert.deepEqual(toasts, ['Update the server to send context-only mentions.'])
      // A wake still goes, as the `@Name` an older server reads it by.
      editor.replaceChildren(botMentionChip('b1', 'Pesquisa'), ' ok')
      await act(() => {
        assert.equal(send('@Pesquisa ok', [], undefined, { fromEditor: true }), true)
      })
      assert.deepEqual(calls, [{}])
      // A Bot no longer in the group cannot be sent as a chip.
      toasts.length = 0
      editor.replaceChildren(botMentionChip('gone', 'Gone'), ' ok')
      assert.equal(send('@Gone ok', [], undefined, { fromEditor: true }), false)
      assert.deepEqual(toasts, ['This Bot mention is no longer valid. Select the Bot again.'])
    },
  )
})

test('a seed with identical text does not inherit the editor’s citation', async () => {
  const { botMentionChip } = await import('./composerBotMentions')

  await inComposer(
    {
      teamId: 'team',
      sessionId: 'group',
      only: { agents: bots, selfId: 'u1', botMentionModes: true },
    },
    async (_type, { editor, mentions }) => {
      editor.replaceChildren(botMentionChip('b1', 'Pesquisa', 'reference'))
      await act(() => {
        mentions().wrapSend((_text, _paths, _people, options) => {
          assert.equal(options?.botMentions, undefined)

          return true
        })('@Pesquisa', [])
      })
    },
  )
})
