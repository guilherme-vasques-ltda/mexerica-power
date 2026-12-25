import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const calls: unknown[][] = []
let failInstructions = false
const directory = [
  { id: 'me', name: 'Ana', bots: [{ sessionId: 'bot-1', title: 'Pip', public: false }] },
]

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
  assert.match(editor.container.textContent, /This Bot has no notebook you can open here/)
  targets.push(own)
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

  assert.match(editor.container.textContent, /This Bot has no notebook you can open here/)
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
