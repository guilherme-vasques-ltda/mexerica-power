// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef } from 'react'

let offline = false
let todoistState: unknown
let todoistReads = 0
const todoistScope = {
  teamId: 'team',
  userId: 'u1',
  channelId: 'here',
  botId: 'bot-todoist',
  botName: 'Tarefas',
}

mock.module('../../../mexerica/todoist/TodoistDraftPanel', () => ({
  TodoistDraftPanel: ({
    onApply,
    onClose,
  }: {
    onApply: (text: string) => void
    onClose: () => void
  }) =>
    createElement(
      'aside',
      null,
      createElement('button', { onClick: () => onApply('Todoist project [proj-2]') }, 'Apply'),
      createElement('button', { onClick: onClose }, 'Cancel'),
    ),
}))
const reads = { members: 0, chats: 0 }
const modelConfigCalls: string[] = []
const runtimeList = [
  {
    id: 'rt-claude',
    provider: 'claude-code',
    label: 'Claude Code',
    status: 'active',
    kind: 'local',
    local: {
      ownerUserId: 'u1',
      deviceId: 'd1',
      deviceLabel: 'Mac',
      signedIn: true,
      online: true,
    },
    createdAt: '',
  },
  {
    id: 'rt-offline',
    provider: 'codex',
    label: 'Codex',
    status: 'active',
    kind: 'local',
    local: {
      ownerUserId: 'u1',
      deviceId: 'd1',
      deviceLabel: 'Mac',
      signedIn: true,
      online: false,
    },
    createdAt: '',
  },
  {
    id: 'rt-disabled',
    provider: 'opencode',
    label: 'OpenCode',
    status: 'disabled',
    kind: 'local',
    local: {
      ownerUserId: 'u1',
      deviceId: 'd1',
      deviceLabel: 'Mac',
      signedIn: true,
      online: true,
    },
    createdAt: '',
  },
]
const modelConfigs: Record<string, unknown> = {
  'rt-claude': {
    status: 'ready',
    options: [
      {
        id: 'model',
        name: 'Model',
        kind: 'model',
        currentValue: 'anthropic/claude-sonnet-5',
        options: [
          { value: 'anthropic/claude-sonnet-5', name: 'Anthropic/Claude Sonnet 5' },
          { value: 'openai/gpt-5', name: 'OpenAI/GPT-5' },
        ],
      },
    ],
  },
  'rt-offline': {
    status: 'ready',
    options: [
      {
        id: 'model',
        name: 'Model',
        kind: 'model',
        currentValue: 'inactive/ghost',
        options: [{ value: 'inactive/ghost', name: 'Offline/Ghost Model' }],
      },
    ],
  },
  'rt-disabled': {
    status: 'ready',
    options: [
      {
        id: 'model',
        name: 'Model',
        kind: 'model',
        currentValue: 'disabled/model',
        options: [{ value: 'disabled/model', name: 'Disabled/Disabled Model' }],
      },
    ],
  },
}

const PROJECT = '11111111-1111-4111-8111-111111111111'
const DELIVERABLE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'u1' }) }))
mock.module('../../../api.ts', () => ({
  decideErrorToast: () => null,
  api: {
    atlasListTeamMembers: async () => {
      reads.members++
      if (offline) throw new Error('offline')

      return [
        { id: 'u1', name: 'Alice Chen', username: 'alice', email: 'alice@example.test' },
        { id: 'u2', name: 'Ben', email: 'ben@example.test' },
      ]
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
                {
                  sessionId: 'p1',
                  title: 'Loja task',
                  firstMessage: '',
                  lastActiveAt: '',
                  mexericaProjectId: PROJECT,
                },
              ]
            : [],
      }
    },
    atlasListRuntimeInstances: async () => runtimeList,
    atlasGetRuntimeModelConfig: async (_teamId: string, runtimeId: string) => {
      modelConfigCalls.push(runtimeId)

      return modelConfigs[runtimeId]
    },
    agentSetSessionConfig: async () => {
      throw new Error('the mention menu never changes the conversation model')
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
              : option.kind === 'model'
                ? `${(option.model as { label: string; provider: string }).label} · ${(option.model as { provider: string }).provider}`
                : option.kind === 'deliverable'
                  ? `Deliverable: ${(option.deliverable as { title: string }).title}`
                  : option.kind === 'todoist'
                    ? `Todoist ${option.action}`
                    : [(option.session as { title: string }).title, option.detail]
                        .filter(Boolean)
                        .join(' '),
        ),
      ),
    ),
}))

mock.module('../../ui/alert-dialog', () => ({ AppAlertDialog: () => null }))
mock.module('../ComputerUseConfirm', () => ({ ComputerUseConfirm: () => null }))

// In short steps: React renders what the reads bring only as each `act` ends.
async function wait(ms: number) {
  for (let left = ms; left > 0; left -= 50)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
}

/** Mounts the composer's @ menu over `scope` and hands `check` a way to type into it. */
async function inComposer(
  scope: Parameters<typeof import('./useComposerMentions').useComposerMentions>[2],
  check: (
    type: (text: string, offset?: number) => Promise<string>,
    composer: {
      selectFirst: () => Promise<void>
      /** Presses a key; true when the menu took it. */
      keys: (name: string) => Promise<boolean>
      send: (text: string) => Promise<unknown>
      editor: HTMLDivElement
      click: (label: string) => Promise<void>
      composingEnter: () => Promise<boolean>
    },
  ) => Promise<void>,
  beforeMount?: (dom: Window) => void,
) {
  const dom = new Window()
  const values = {
    window: dom,
    navigator: dom.navigator,
    document: dom.document,
    Node: dom.Node,
    HTMLElement: dom.HTMLElement,
    MutationObserver: dom.MutationObserver,
    Element: dom.Element,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  Object.assign(dom, {
    api: {
      mexericaTodoistList: async () => {
        todoistReads++

        return todoistState
      },
    },
  })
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

  editor.contentEditable = 'true'

  document.body.append(container, editor)
  const editorRef = createRef<HTMLDivElement>() as { current: HTMLDivElement | null }

  editorRef.current = editor
  let onInput = () => {}
  let onKeyDown: (event: unknown) => boolean = (_event: unknown) => true
  let wrapSend:
    ((send: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown) | undefined
  const Probe = () => {
    const mentions = useComposerMentions(editorRef, () => {}, scope, {
      options: { devices: [{ deviceId: 'd1', label: 'Build box', platform: 'linux' }] },
      value: { deviceIds: [] },
      onChange: () => {},
    } as never)

    onInput = mentions.onInput
    onKeyDown = mentions.onKeyDown
    wrapSend = mentions.wrapSend

    return mentions.ui
  }
  /** Types `text` into the composer, caret at its end. */
  const type = async (text: string, offset = text.length) => {
    // As typing does, keep the caret's own text node while there is only one.
    const only = editor.childNodes.length === 1 && editor.firstChild?.nodeType === Node.TEXT_NODE

    if (only) (editor.firstChild as Text).data = text
    else editor.textContent = text
    const node = editor.firstChild as Text

    window.getSelection()?.collapse(node, offset)
    await act(async () => onInput())

    return document.body.textContent ?? ''
  }
  const selectFirst = async () => {
    await act(async () => {
      onKeyDown({
        key: 'Enter',
        shiftKey: false,
        nativeEvent: { isComposing: false },
        preventDefault() {},
      })
    })
  }
  const keys = async (name: string) => {
    let taken = false

    await act(async () => {
      taken = onKeyDown(key(name))
    })

    return taken
  }

  async function click(label: string) {
    const button = Array.from(container.querySelectorAll('button')).find(
      (row) => row.textContent === label,
    )

    assert.ok(button)
    await act(async () => button.click())
  }
  async function composingEnter() {
    let taken = false

    await act(async () => {
      taken = onKeyDown({ ...key('Enter'), nativeEvent: { isComposing: true } })
    })

    return taken
  }
  const send = async (text: string) => {
    let sent: unknown
    const wrapped = wrapSend!((...args: unknown[]) => {
      sent = args

      return true
    })

    await act(async () => {
      wrapped(text, [], undefined, undefined)
    })

    return sent
  }
  const root = createRoot(container)

  try {
    beforeMount?.(dom)
    await act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(Probe),
        ),
      ),
    )
    // The composer reads what the menu offers as it opens, before any @.
    await wait(200)
    await check(type, { selectFirst, keys, send, editor, click, composingEnter })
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

test("a chat that is an Agent's own offers that Agent among those to cite", async () => {
  const agents = [{ sessionId: 'own', title: 'Aurora Shop', ownerId: 'u1' }]

  await inComposer(
    { teamId: 'team', sessionId: 'own', only: { agents, selfId: 'u1' } },
    async (type) => {
      assert.match(await type('@Aurora'), /Aurora Shop/)
    },
  )
})

test('typing part of a model name offers it with its provider, and never inactive models', async () => {
  modelConfigCalls.length = 0
  await inComposer({ teamId: 'team', sessionId: 'here' }, async (type) => {
    const all = await type('@')

    assert.match(all, /Claude Sonnet 5 · Anthropic/)
    assert.match(all, /GPT-5 · OpenAI/)
    assert.doesNotMatch(all, /Ghost Model|Disabled Model/)
    const models = await type('@son')

    assert.match(models, /Claude Sonnet 5 · Anthropic/)
    assert.doesNotMatch(models, /GPT-5|Alice Chen/)
    assert.doesNotMatch(models, /runtime|engine/i)
    await wait(100)
    assert.deepEqual([...new Set(modelConfigCalls)].sort(), ['rt-claude'])
  })
})

test('picking a model inserts a clean chip and sends the structured hint without changing the chat model', async () => {
  await inComposer(
    { teamId: 'team', sessionId: 'here' },
    async (type, { selectFirst, send, editor }) => {
      await type('@son')
      await selectFirst()
      const chip = editor.querySelector<HTMLElement>('[data-model-hint]')

      assert.ok(chip)
      assert.equal(chip.textContent, '@Claude Sonnet 5')
      assert.equal(editor.textContent, '@Claude Sonnet 5 ')
      const sent = (await send('@Claude Sonnet 5 ')) as unknown[]

      assert.deepEqual(sent[2], [])
      assert.deepEqual((sent[3] as { modelHint?: unknown }).modelHint, {
        model: 'anthropic/claude-sonnet-5',
        label: 'Claude Sonnet 5',
        runtimeId: 'rt-claude',
      })

      // Backspace deletes the chip as one node; nothing structured goes out.
      await act(async () => {
        chip.remove()
        editor.textContent = ''
      })
      assert.equal(editor.querySelector('[data-model-hint]'), null)
      const plain = (await send('@Claude Sonnet 5')) as unknown[]

      assert.equal((plain[3] as { modelHint?: unknown } | undefined)?.modelHint, undefined)
    },
  )
})

test('turning off the local model switch hides the Models section', async () => {
  await inComposer(
    { teamId: 'team', sessionId: 'here' },
    async (type) => {
      const menu = await type('@')

      assert.match(menu, /Alice Chen/)
      assert.doesNotMatch(menu, /Claude Sonnet 5|GPT-5/)
    },
    (dom) => {
      dom.localStorage.setItem('mexerica.mentionModels.enabled', 'off')
    },
  )
})

const projectsApi = async (_team: string, op: { kind: string }) =>
  op.kind === 'capabilities'
    ? { ok: true, value: { projects: 1, deliverables: 1, deliverableMentions: 1 } }
    : {
        ok: true,
        value: {
          items: [
            {
              id: DELIVERABLE,
              projectId: PROJECT,
              folder: '',
              kind: 'plan',
              title: 'Plano aprovado',
              status: 'todo',
              link: null,
              source: { by: 'person', userId: 'u1' },
              revision: 1,
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
              canManage: true,
            },
          ],
        },
      }

test("inside a project, @ offers its deliverables and a pick sends only the deliverable's link", async () => {
  await inComposer(
    { teamId: 'team-p', sessionId: 'p1' },
    async (type, { selectFirst, editor }) => {
      await wait(300)
      assert.match(await type('@plano'), /Deliverable: Plano aprovado/)
      await selectFirst()
      const chip = editor.querySelector<HTMLElement>('[data-atlas-url]')

      assert.ok(chip)
      assert.equal(
        chip.dataset.atlasUrl,
        `https://web.mexerica.app/teams/team-p/projects/${PROJECT}/deliverables/${DELIVERABLE}`,
      )
      assert.doesNotMatch(chip.dataset.atlasUrl ?? '', /Plano/)
    },
    (dom) => Object.assign(dom, { api: { mexericaProjects: projectsApi } }),
  )
})

test('outside a project, @ offers no deliverables', async () => {
  await inComposer(
    { teamId: 'team-p', sessionId: 'here' },
    async (type) => {
      await wait(300)
      assert.doesNotMatch(await type('@'), /Deliverable:/)
    },
    (dom) => Object.assign(dom, { api: { mexericaProjects: projectsApi } }),
  )
})

const key = (name: string) => ({
  key: name,
  shiftKey: false,
  nativeEvent: { isComposing: false },
  preventDefault() {},
})

test('a name with a space narrows the menu, and ordinary text closes it', async () => {
  await inComposer({ teamId: 'team', sessionId: 'here' }, async (type) => {
    assert.match(await type('oi @alice ch'), /Alice Chen/)
    assert.doesNotMatch(await type('oi @alice tudo bem?'), /Alice Chen/)
    assert.match(await type('oi @alice tudo bem? @ali'), /Alice Chen/)
  })
})

test('Enter after a trailing space sends as typed, unless a row was chosen', async () => {
  await inComposer({ teamId: 'team', sessionId: 'here' }, async (type, { keys, editor }) => {
    assert.match(await type('@alice '), /Alice Chen/)
    assert.equal(await keys('Enter'), false, 'the composer keeps Enter and sends')
    assert.equal(editor.textContent, '@alice ')

    await type('@alice ')
    assert.equal(await keys('ArrowDown'), true)
    assert.equal(await keys('Enter'), true)
    assert.equal(editor.textContent, '@Alice Chen ')
  })
})

test('Escape closes the menu until another @ is typed, and Enter then sends', async () => {
  await inComposer({ teamId: 'team', sessionId: 'here' }, async (type, { keys, editor }) => {
    await type('@ali')
    assert.equal(await keys('Escape'), true)
    assert.doesNotMatch(await type('@alice'), /Alice Chen/)
    assert.equal(await keys('Enter'), false)
    assert.equal(editor.querySelector('[data-mention-user-id]'), null)
    assert.match(await type('@alice @ali'), /Alice Chen/)
  })
})

test('two Bots with the same name show their owners and can be called or cited separately', async () => {
  const agents = [
    { sessionId: 'one', title: 'Review', ownerId: 'u1', mentionModes: true as const },
    { sessionId: 'two', title: 'Review', ownerId: 'u2', mentionModes: true as const },
  ]

  await inComposer(
    { teamId: 'team', sessionId: 'group', only: { agents, selfId: 'u1' } },
    async (type, { selectFirst, keys, send }) => {
      const menu = await type('@Review')

      assert.match(menu, /Call Agent/)
      assert.match(menu, /Mention only/)
      assert.match(menu, /Alice Chen/)
      assert.match(menu, /Ben/)
      await selectFirst()
      const wake = (await send('@Review ')) as unknown[]

      assert.deepEqual(wake[2], [{ id: 'agent:wake:one', displayName: 'Review', offset: 0 }])
      await type('@Review')
      for (let n = 0; n < 3; n++) await keys('ArrowDown')
      await selectFirst()
      const mention = (await send('@Review ')) as unknown[]

      assert.deepEqual(mention[2], [
        { id: 'agent:reference:two', displayName: 'Review', offset: 0 },
      ])
    },
  )
})

test('a failed member read can be retried without clearing the mention', async () => {
  offline = true
  try {
    await inComposer({ teamId: 'team', sessionId: 'here' }, async (type) => {
      assert.match(await type('@ali'), /Failed to load team members/)
      offline = false
      await act(async () => document.querySelector('button')!.click())
      await act(async () => wait(30))
      assert.match(document.body.textContent ?? '', /Alice Chen/)
    })
  } finally {
    offline = false
  }
})

test('Todoist requires an explicit prefix and replaces only the original mention after approval', async () => {
  todoistState = { available: true, openTasks: true, draftAccess: true, bots: null }
  try {
    await inComposer(
      { teamId: 'team', sessionId: 'here', todoist: todoistScope },
      async (type, { keys, editor, click, composingEnter, send }) => {
        assert.doesNotMatch(await type('@to'), /Todoist connect/u)
        const draft = 'Liste @tod para hoje'

        assert.match(await type(draft, 10), /Todoist connect/u)
        const reads = todoistReads

        assert.equal(await composingEnter(), false)
        assert.equal(editor.textContent, draft)
        assert.equal(await keys('Tab'), true)
        assert.equal(editor.textContent, draft)
        assert.equal(await send(draft), undefined)
        await click('Cancel')
        assert.equal(editor.textContent, draft)
        await type('@')
        assert.match(await type(draft, 10), /Todoist connect/u)
        await keys('Enter')
        await click('Apply')
        assert.equal(editor.textContent, 'Liste Todoist project [proj-2] para hoje')
        assert.equal(todoistReads, reads)
      },
    )
  } finally {
    todoistState = undefined
  }
})

test('Todoist keeps a newer draft and hides from servers without the pilot', async () => {
  todoistState = { available: true, openTasks: true, draftAccess: true, bots: null }
  try {
    await inComposer(
      { teamId: 'team', sessionId: 'here', todoist: todoistScope },
      async (type, { keys, editor, click }) => {
        assert.match(await type('@tod'), /Todoist connect/u)
        await keys('Enter')
        editor.textContent = '@tod edit in this window'
        await click('Apply')
        assert.equal(editor.textContent, '@tod edit in this window')
        await click('Cancel')
        await type('New @tod')
        await keys('Enter')
        document.defaultView?.dispatchEvent(new window.StorageEvent('storage', { key: null }))
        await click('Apply')
        assert.equal(editor.textContent, 'New @tod')
      },
    )
    todoistState = { available: true, openTasks: true, bots: null }
    await inComposer(
      { teamId: 'team', sessionId: 'here', todoist: { ...todoistScope, teamId: 'new-team' } },
      async (type) => assert.doesNotMatch(await type('@tod'), /Todoist/u),
    )
  } finally {
    todoistState = undefined
  }
})
