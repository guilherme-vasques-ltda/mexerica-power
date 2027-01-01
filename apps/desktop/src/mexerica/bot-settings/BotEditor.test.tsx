import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const calls: unknown[][] = []
let failInstructions = false
const listed: { sessionId: string; title: string; public: boolean; teammatesMcp?: boolean } = {
  sessionId: 'bot-1',
  title: 'Pip',
  public: false,
}
const directory = [{ id: 'me', name: 'Ana', bots: [listed] }]

mock.module('../../api', () => ({
  api: {
    agentRenameConversation: async (...args: unknown[]) => {
      calls.push(['rename', ...args])

      return { title: args[1] }
    },
    agentSetConversationAvatar: async (...args: unknown[]) => {
      calls.push(['avatar', ...args])
    },
    agentSetBotInstructions: async (...args: unknown[]) => {
      calls.push(['instructions', ...args])
      if (failInstructions) throw new Error('offline')

      return { instructions: args[1] }
    },
    agentSetBotPublic: async (...args: unknown[]) => {
      calls.push(['public', ...args])
    },
    agentSetTeammatesMcp: async (...args: unknown[]) => {
      calls.push(['teammatesMcp', ...args])
    },
    agentListTriggers: async () => [],
  },
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: { apiError: () => {}, error: () => {}, success: () => {} },
}))
mock.module('../../components/agent/BotAvatarImage', () => ({ BotAvatarImage: () => null }))
mock.module('../../components/agent/useTeamDirectory', () => ({
  useTeamDirectory: () => directory,
}))
// React reads the DOM it runs in once, on import: its change events need the window first.
const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const targets = [
  { scope: 'bot', sessionId: 'bot-2', title: 'Tuco', canWrite: true },
  { scope: 'bot', sessionId: 'bot-1', title: 'Pip', canWrite: true },
]
const reads: { op: string; sessionId?: string }[] = []
let fromPackage = false

Reflect.set(dom, 'api', {
  mexericaPublicBotsAvailable: async () => true,
  mexericaInstructionReviewOffered: async () => false,
  mexericaInstructionVersionsOffered: async () => true,
  mexericaInstructionVersions: async () => [
    { revision: 2, source: 'person' },
    { revision: 1, source: 'earlier' },
  ],
  mexericaInstructionVersion: async ({ revision }: { revision: number }) => ({
    revision,
    instructions: revision === 1 ? 'Be formal.' : 'Be brief.',
  }),
  mexericaRestoreInstructions: async (request: object) => {
    calls.push(['restore', request])

    return { instructions: 'Be formal.', revision: 3 }
  },
  mexericaBotPackages: async () => [{ id: 'reviewer' }],
  mexericaBotPackagesRequest: async (_method: string, path: string) => {
    if (path.endsWith('/capabilities'))
      return fromPackage
        ? { ok: true, body: { botPackages: { version: 1 } } }
        : { ok: false, status: 404 }
    if (path.endsWith('/installed'))
      return {
        ok: true,
        body: { bots: [{ botId: 'bot-1', packageId: 'reviewer', version: '1.0.0', title: 'Pip' }] },
      }

    return {
      ok: true,
      body: {
        packageId: 'reviewer',
        version: '1.0.0',
        revision: 1,
        skills: [{ key: 'writing', description: 'Proofread drafts', needs: ['gmail', 'drive'] }],
        requirements: [
          { provider: 'gmail', state: 'missing' },
          { provider: 'drive', state: 'ready' },
        ],
        commands: [{ key: 'proofread', description: 'Reads a draft', needs: [] }],
      },
    }
  },
  memoryCenter: async (_team: string, cmd: { op: string; sessionId?: string }) => {
    reads.push(cmd)

    return cmd.op === 'targets' ? { targets } : { items: [] }
  },
})

const { createRoot } = await import('react-dom/client')
const { rememberAgentCommands } = await import('../../components/agent/panel/slashUsage')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { receiveAgentAvatars, agentAvatarBackground } = await import('../../lib/agentAvatarChoices')
const { publishRuntimeStates } = await import('../../lib/agentRuntimeStates')
const { queryClient } = await import('../../lib/query/client')
const { leaveSettings } = await import('../settings-link/leaveGuard')
const { BotEditor } = await import('./BotEditor')
const { BotSkills } = await import('./BotSkills')

type Props = Parameters<typeof BotEditor>[0]

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function render(props: Partial<Props> = {}) {
  calls.length = 0
  reads.length = 0
  failInstructions = false
  receiveAgentAvatars(
    [{ sessionId: 'bot-1', avatar: '07-ada', avatarBackground: 'sky' }],
    Date.now(),
  )
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const show = (next: Partial<Props>) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <CurrentUserContext value={{ id: 'me', name: 'Ana', username: 'ana', email: '' }}>
            <BotEditor
              teamId="team-1"
              bot="bot-1"
              title="Pip"
              instructions="Be brief."
              runtimeId="r1"
              sections={(tab) => <p>applies at once: {tab}</p>}
              {...props}
              {...next}
            />
          </CurrentUserContext>
        </QueryClientProvider>,
      ),
    )

  await show({})
  await settle()
  const button = (name: string) =>
    [...dom.document.querySelectorAll('button')].find((el) => el.textContent === name)
  const press = async (name: string) => {
    const el = button(name)

    assert.ok(el, name)
    await act(async () => el.click())
    await settle()
  }
  const tab = async (name: string) => {
    const el = [...container.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name)

    assert.ok(el, name)
    await act(async () => (el as unknown as HTMLElement).click())
    await settle()
  }
  const type = (el: unknown, value: string) =>
    act(async () => {
      const field = el as HTMLInputElement
      const proto = field.tagName === 'TEXTAREA' ? dom.HTMLTextAreaElement : dom.HTMLInputElement

      Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set?.call(field, value)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })

  return {
    container,
    show,
    button,
    press,
    tab,
    type,
    name: () => container.querySelector('input[maxlength="120"]') as unknown as HTMLInputElement,
    text: () => container.querySelector('textarea') as unknown as HTMLTextAreaElement,
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
    },
  }
}

test('one Save covers the background and, from Instructions, the instructions', async () => {
  const editor = await render()
  const backgrounds = editor.container.querySelector('[role="radiogroup"][aria-label="Background"]')
  const preview = () =>
    [...editor.container.querySelectorAll('span[style]')].map(
      (span) => (span as unknown as HTMLElement).style.background,
    )

  assert.equal(editor.button('Save'), undefined, 'nothing to save yet')
  assert.ok(backgrounds, 'the editor offers a background for the character')
  assert.equal(
    backgrounds.querySelector('[aria-checked="true"]')?.getAttribute('aria-label'),
    'Sky',
  )
  assert.ok(preview().some((color) => color.includes('avatar-sky')))
  await act(async () =>
    (backgrounds.querySelector('[aria-label="Mint"]') as unknown as HTMLElement).click(),
  )
  assert.ok(preview().some((color) => color.includes('avatar-mint')))
  await editor.tab('Instructions')
  assert.equal(editor.text().value, 'Be brief.', 'Instructions opens on the saved text')
  await editor.type(editor.text(), 'Be brief and kind.')
  await editor.press('Save')
  assert.deepEqual(calls, [
    ['avatar', 'bot-1', '07-ada', 'team-1', 'mint'],
    ['instructions', 'bot-1', 'Be brief and kind.', 'team-1'],
  ])
  assert.equal(agentAvatarBackground('bot-1'), 'mint')
  await editor.show({ instructions: 'Be brief and kind.' })
  assert.equal(editor.button('Save'), undefined, 'saved: nothing left to save')
  await editor.unmount()
})

test('Cancel puts back what is saved and sends nothing', async () => {
  const editor = await render()

  await editor.type(editor.name(), 'Pipoca')
  await editor.press('Cancel')
  assert.equal(editor.name().value, 'Pip')
  assert.equal(editor.button('Save'), undefined)
  assert.deepEqual(calls, [])
  await editor.unmount()
})

test('a Save that fails halfway keeps only what is still unsaved', async () => {
  const editor = await render()

  await editor.type(editor.name(), 'Pipoca')
  await editor.tab('Instructions')
  await editor.type(editor.text(), 'Be kind.')
  failInstructions = true
  await editor.press('Save')
  assert.deepEqual(
    calls.map(([call]) => call),
    ['rename', 'instructions'],
  )
  await editor.show({ title: 'Pipoca' })
  assert.equal(editor.text().value, 'Be kind.', 'the text is not lost')
  calls.length = 0
  failInstructions = false
  await editor.press('Save')
  assert.deepEqual(
    calls.map(([call]) => call),
    ['instructions'],
    'the name is not sent twice',
  )
  await editor.unmount()
})

test('leaving asks only while there is something unsaved', async () => {
  const editor = await render()
  let left = 0
  const leave = () => act(async () => leaveSettings(() => left++))

  await leave()
  assert.equal(left, 1)
  await editor.type(editor.name(), 'Pipoca')
  await leave()
  await settle()
  assert.equal(left, 1, 'it asks first')
  assert.match(dom.document.body.textContent, /Your changes to Pip are not saved yet/)
  await editor.press('Keep editing')
  assert.equal(left, 1)
  assert.equal(editor.name().value, 'Pipoca')
  await leave()
  await settle()
  await editor.press('Discard')
  assert.equal(left, 2)
  assert.deepEqual(calls, [])
  await editor.unmount()
  await leave()
  assert.equal(left, 3, 'a closed editor holds nobody')
})

test("each tab shows its own settings, and only this Bot's notebook is read", async () => {
  rememberAgentCommands('r1', [{ name: 'review', description: 'Reviews a change' }])
  const editor = await render({ initialTab: 'connections' })

  assert.match(editor.container.textContent, /applies at once: connections/)
  assert.doesNotMatch(editor.container.textContent, /applies at once: general/)
  await editor.tab('Automations')
  assert.match(editor.container.textContent, /No automations yet/)
  assert.match(editor.container.textContent, /\/review/)
  assert.equal(reads.length, 0, 'the notebook is not read before its tab opens')
  await editor.tab('Instructions')
  assert.deepEqual(
    reads.filter(({ op }) => op === 'entries').map(({ sessionId }) => sessionId),
    ['bot-1'],
  )
  await editor.unmount()
})

test('Enter in the name saves it', async () => {
  const editor = await render()

  await editor.type(editor.name(), 'Pipoca')
  const submit = editor.name().form?.querySelector<HTMLButtonElement>('button[type="submit"]')

  assert.ok(submit, 'without one, a browser ignores Enter in a form with two text fields')
  await act(async () => submit.click())
  await settle()
  assert.deepEqual(calls, [['rename', 'bot-1', 'Pipoca', 'team-1']])
  await editor.unmount()
})

test('Commands show what the AI of this Bot lists now, without a visit to its session', async () => {
  const editor = await render({ initialTab: 'automations', runtimeId: 'never-listed' })

  assert.match(editor.container.textContent, /No commands yet/)
  await act(async () =>
    publishRuntimeStates([
      [
        'bot-1',
        { state: 'idle', commands: [{ name: 'deploy', description: 'Ships it' }] } as never,
      ],
    ]),
  )
  assert.match(editor.container.textContent, /\/deploy/)
  assert.doesNotMatch(editor.container.textContent, /No commands yet/)
  await editor.unmount()
})

test('Commands include the ones the package of this Bot brought, as the chat does', async () => {
  fromPackage = true
  const editor = await render({ initialTab: 'automations', runtimeId: 'never-listed' })

  await settle()
  assert.match(editor.container.textContent, /\/proofread/)
  fromPackage = false
  await editor.unmount()
})

test('Memory asks again what there is after Public changes', async () => {
  const editor = await render({ initialTab: 'instructions' })
  const asked = () => reads.filter(({ op }) => op === 'targets').length
  const before = asked()
  const own = targets.pop()

  assert.ok(before > 0 && own)
  await editor.tab('General')
  const box = editor.container.querySelector('input[type="checkbox"]')

  assert.ok(box)
  await act(async () => (box as unknown as HTMLElement).click())
  await editor.press('Save')
  assert.deepEqual(calls, [['public', 'bot-1', 'team-1', true]])
  assert.ok(asked() > before)
  await editor.tab('Instructions')
  assert.match(editor.container.textContent, /This Agent has no notebook you can open here/)
  targets.push(own)
  await editor.unmount()
})

test('the owner lets teammates use the team MCP servers, apart from Public', async () => {
  const label = 'Teammates can use the team’s connectors through this Agent'
  const older = await render()

  assert.ok(!older.container.textContent.includes(label))
  await older.unmount()
  listed.teammatesMcp = false
  const editor = await render()
  const box = [...editor.container.querySelectorAll('label')]
    .find((row) => row.textContent.includes(label))
    ?.querySelector('input[type="checkbox"]')

  assert.ok(box)
  await act(async () => (box as unknown as HTMLElement).click())
  await editor.press('Save')
  assert.deepEqual(calls, [['teammatesMcp', 'bot-1', 'team-1', true]])
  delete listed.teammatesMcp
  await editor.unmount()
})

test('Commands and Memory open and close like the other sections', async () => {
  const editor = await render({ initialTab: 'automations' })
  const heading = (title: string) =>
    [...editor.container.querySelectorAll('h3 button')].find((row) => row.textContent === title)

  assert.equal(heading('Commands')?.getAttribute('aria-expanded'), 'true')
  await editor.press('Commands')
  assert.equal(heading('Commands')?.getAttribute('aria-expanded'), 'false')
  await editor.tab('Instructions')
  assert.equal(heading('Memory')?.getAttribute('aria-expanded'), 'true')
  await editor.unmount()
})

test('a Bot whose notebook the server does not list shows none, never another one', async () => {
  const editor = await render({ bot: 'bot-3', initialTab: 'instructions' })

  assert.match(editor.container.textContent, /This Agent has no notebook you can open here/)
  assert.equal(
    reads.some(({ op }) => op === 'entries'),
    false,
  )
  await editor.unmount()
})

test('restoring an earlier text keeps the other edits and leaves no old text to save', async () => {
  const editor = await render()

  await editor.type(editor.name(), 'Pipoca')
  await editor.tab('Instructions')
  await editor.type(editor.text(), 'Be loud.')
  await editor.press('Versions')
  assert.equal(editor.button('Restore version')?.disabled, true, 'an unsaved text is not lost')
  await editor.press('Close')
  await editor.type(editor.text(), 'Be brief.')
  await editor.press('Versions')
  await editor.press('Restore version')
  await editor.press('Restore')
  assert.deepEqual(calls, [
    ['restore', { teamId: 'team-1', sessionId: 'bot-1', revision: 1, expectedRevision: 2 }],
  ])
  await editor.show({ instructions: 'Be formal.' })
  assert.equal(editor.text().value, 'Be formal.')
  assert.equal(editor.name().value, 'Pipoca', 'the name being edited is still there')
  calls.length = 0
  await editor.press('Save')
  assert.deepEqual(
    calls.map(([call]) => call),
    ['rename'],
    'only the name was left to save',
  )
  await editor.unmount()
})

const copySource = {
  sessionId: 'other',
  teamId: 'team-1',
  isOwner: true,
  avatar: '07-ada',
  title: 'Tuco',
  instructions: 'Review drafts.',
  firstMessage: 'Private',
  messageCount: 0,
  createdAt: '',
  lastActiveAt: '',
}

test('copy shows only my other Bots in this team and edits the destination draft before Save', async () => {
  const excluded = [
    { sessionId: 'bot-1' },
    { isOwner: false },
    { isOwner: undefined },
    { group: true },
    { teamId: 'elsewhere' },
    { kind: 'channel' },
    { avatar: undefined },
    { archivedAt: '2024' },
    { instructions: '  ' },
    { berga: true },
    { readOnly: true },
    { credentialSource: { sessionId: 'other' } },
  ] as const
  const editor = await render({
    initialTab: 'instructions',
    rows: [
      copySource,
      ...excluded.map((change, i) => ({
        ...copySource,
        sessionId: 'skip' + i,
        title: 'Excluded',
        ...change,
      })),
    ],
  })
  const preview = async () => {
    await editor.press('Copy from another Agent')
    const list = editor.container.querySelector('[aria-label="Choose an Agent"]')

    assert.ok(list)
    assert.equal(list.querySelectorAll('button').length, 1)
    assert.ok(list.textContent.includes('Tuco'))
    assert.equal(list.textContent.includes('Private'), false)
    await act(async () => list.querySelector('button')?.click())
  }

  try {
    await editor.type(editor.text(), 'Keep this draft.')
    await preview()
    await editor.press('Add at the end')
    assert.equal(editor.text().value, 'Keep this draft.\n\nReview drafts.')
    await editor.press('Undo')
    assert.equal(editor.text().value, 'Keep this draft.')
    await preview()
    await editor.press('Replace')
    assert.equal(editor.text().value, copySource.instructions)
    await editor.tab('Skills')
    await editor.tab('Instructions')
    assert.equal(editor.text().value, 'Review drafts.')
    assert.deepEqual(calls, [])
    await editor.type(editor.text(), 'Review drafts weekly.')
    await editor.press('Save')
    assert.deepEqual(calls, [['instructions', 'bot-1', 'Review drafts weekly.', 'team-1']])
    assert.equal(copySource.instructions, 'Review drafts.')
  } finally {
    await editor.unmount()
  }
})

test('copy into blank instructions can be cancelled, and append never truncates long drafts', async () => {
  const editor = await render({ initialTab: 'instructions', rows: [copySource], instructions: '' })
  const pick = async () => {
    await editor.press('Copy from another Agent')
    await act(async () =>
      editor.container.querySelector('[aria-label="Choose an Agent"] button')?.click(),
    )
  }

  try {
    await pick()
    await editor.press('Copy')
    assert.equal(editor.text().value, copySource.instructions)
    await editor.press('Cancel')
    assert.equal(editor.text().value, '')
    await editor.type(editor.text(), 'x'.repeat(7999))
    await pick()
    assert.equal(editor.button('Add at the end')?.disabled, true)
    assert.equal(editor.text().value.length, 7999)
    await editor.show({ rows: [] })
    assert.equal(editor.button('Replace'), undefined)
    assert.ok(
      editor.container.textContent.includes('No other Agent of yours has saved instructions.'),
    )
    assert.deepEqual(calls, [])
  } finally {
    await editor.unmount()
  }
})

test('Skills lists the installed package, its dependencies and the limitation of the built-in AI', async () => {
  fromPackage = true
  const editor = await render({
    initialTab: 'skills',
    sections: (tab) =>
      tab === 'skills' ? <BotSkills teamId="team-1" bot="bot-1" builtIn /> : null,
  })

  try {
    const text = editor.container.textContent

    for (const label of [
      'The built-in AI does not load these skills.',
      'Agent package',
      'writing',
      'Proofread drafts',
      'Gmail · Unavailable',
      'Ready',
      'Manage skills',
    ])
      assert.ok(text.includes(label), label + ' ' + text)
    assert.ok(!text.includes('Reads a draft'))
    let opened = ''

    dom.addEventListener(
      'mexerica:open-settings',
      (event) => {
        opened = (event as unknown as CustomEvent<string>).detail
      },
      { once: true },
    )
    await editor.press('Manage skills')
    assert.equal(opened, 'workspace.skills')
  } finally {
    fromPackage = false
    await editor.unmount()
  }
})

test('the editor switch restores the earlier tabs without changing the Bot', async () => {
  const { botSkillsAndCopy } = await import('./editorOptions')

  botSkillsAndCopy.set(false)
  const editor = await render({ initialTab: 'skills' })

  try {
    assert.equal(editor.button('Skills'), undefined)
    assert.equal(editor.button('Connections')?.getAttribute('aria-selected'), 'true')
    await editor.tab('Instructions')
    assert.equal(editor.button('Copy from another Agent'), undefined)
    assert.deepEqual(calls, [])
  } finally {
    await editor.unmount()
    botSkillsAndCopy.set(true)
  }
})

test('a section can show another tab, and what was being written in it stays', async () => {
  const editor = await render({
    initialTab: 'connections',
    sections: (tab, openTab) =>
      tab === 'connections' && (
        <>
          <textarea aria-label="Note" />
          <button onClick={() => openTab('automations')}>Go to automations</button>
        </>
      ),
  })
  const note = () =>
    editor.container.querySelector('textarea[aria-label="Note"]') as unknown as HTMLTextAreaElement

  await editor.type(note(), 'Not saved yet')
  await editor.press('Go to automations')
  const shown = editor.container.querySelector('[role="tab"][aria-selected="true"]')

  assert.equal(shown?.textContent, 'Automations')
  assert.equal(dom.document.activeElement, shown)
  await editor.tab('Connections')
  assert.equal(note().value, 'Not saved yet')
  await editor.unmount()
})
