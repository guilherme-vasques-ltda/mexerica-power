import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useEffect } from 'react'

import { atlasError } from '../../api/errors'
import { composerDraftKey } from '../../components/agent/panel/composerDrafts'

import type { ReplyPreferences, ReplySwitch } from '../../../shared/mexerica/reply-suggestions'
import type { AgentPersistedMessage } from '../../api'
import type { UserInfo } from '../../types'
import type { ReplyOffer } from './replies'

const dom = new Window()
let server: ReplySwitch | null
let refuse = false
const asked = mock((_channel: string, messageId: string) =>
  Promise.resolve({ version: 1, messageId, suggestions: ['Qual o prazo?', 'Prefiro a azul'] }),
)
const saved = mock((enabled: boolean) => {
  if (refuse) return Promise.reject(new Error('offline'))
  server &&= { ...server, enabled }

  return Promise.resolve({ version: 1, enabled })
})

const preferences = mock(async (_teamId: string, update: ReplyPreferences) => {
  if (refuse || !server) throw new Error('offline')
  server = { ...server, preferences: update, revision: `updated-${server.revision ?? ''}` }

  return server
})

Object.assign(dom, {
  api: {
    mexericaReplySwitch: () => Promise.resolve(server),
    mexericaSetReplySwitch: saved,
    mexericaSetReplyPreferences: preferences,
    mexericaReplySuggestions: asked,
  },
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  CustomEvent: dom.CustomEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
Object.defineProperty(globalThis, 'navigator', { value: dom.navigator, configurable: true })

const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast')
const errors: unknown[] = []

toast.apiError = (title: unknown) => errors.push(title) as never
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { dismissNextPrompt } = await import('./offer')
const { NextPromptBar } = await import('./NextPromptBar')
const { setShowsNextPrompt } = await import('./preference')
const { answerable, useReplySuggestions } = await import('./replies')
const { ReplySuggestionsPreference } = await import('./ReplySuggestionsPreference')

const said = (id: string, type: 'agent' | 'user', ago = 0): AgentPersistedMessage => ({
  id,
  role: type === 'agent' ? 'assistant' : 'user',
  parts: [{ type: 'text', text: 'oi' }],
  metadata: {
    version: 1,
    sender: { type, id: type, displayName: type },
    source: type === 'agent' ? 'agent.thread' : 'nuphos',
    sentAt: new Date(Date.now() - ago).toISOString(),
  },
})

async function mount(node: React.ReactNode) {
  const host = dom.document.createElement('div')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const rerender = (next: React.ReactNode) =>
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <CurrentUserContext.Provider value={{ id: 'ana' } as UserInfo}>
            {next}
          </CurrentUserContext.Provider>
        </QueryClientProvider>,
      ),
    )

  await rerender(node)
  await act(() => Bun.sleep(10))

  return {
    host,
    rerender,
    button: (name: string) =>
      [...host.querySelectorAll('button')].find(
        (b) => b.textContent?.includes(name) || b.getAttribute('aria-label')?.startsWith(name),
      ) as HTMLButtonElement | undefined,
    done: () => act(() => root.unmount()),
  }
}

let offer: ReplyOffer | undefined

type ChatProps = {
  messages: AgentPersistedMessage[]
  free?: boolean
  working?: boolean
  empty?: boolean
}

function Chat({ messages, free = true, working = false, empty = true }: ChatProps) {
  const current = useReplySuggestions('team', 'chat', messages, { free, working, empty })

  useEffect(() => {
    offer = current
  }, [current])

  return null
}

/** Past the wait for the Bot's last message, then the answer. */
async function settle() {
  await act(() => Bun.sleep(700))
  await act(() => Bun.sleep(20))
}

beforeEach(() => {
  server = { version: 1, enabled: true, ai: 'ready' }
  refuse = false
  offer = undefined
  asked.mockClear()
  saved.mockClear()
  preferences.mockClear()
  errors.length = 0
  setShowsNextPrompt('ana', true)
})

test('asks once for the message the Bot settled on, and drops it when the chat moves on', async () => {
  const first = said('m1', 'agent')
  const last = said('m2', 'agent')
  const view = await mount(<Chat messages={[first]} />)

  await view.rerender(<Chat messages={[first, last]} />)
  await settle()
  expect(asked.mock.calls).toEqual([['chat', 'm2']])
  expect(offer).toEqual({ teamId: 'team', id: 'm2', options: ['Qual o prazo?', 'Prefiro a azul'] })
  // A question or an approval comes first, and nothing is asked again after it.
  await view.rerender(<Chat messages={[first, last]} free={false} />)
  expect(offer).toBeUndefined()
  await view.rerender(<Chat messages={[first, last]} />)
  expect(offer?.id).toBe('m2')
  await view.rerender(<Chat messages={[first, last, said('m3', 'user')]} />)
  expect(offer).toBeUndefined()
  await settle()
  expect(asked).toHaveBeenCalledTimes(1)
  await view.done()
})

test('an active turn spends no prediction call until the Bot finishes', async () => {
  const first = said('m1', 'agent')
  const last = said('m2', 'agent')
  const view = await mount(<Chat messages={[first]} working />)

  await act(() => Bun.sleep(300))
  expect(asked).not.toHaveBeenCalled()
  await view.rerender(<Chat messages={[first, last]} working />)
  await act(() => Bun.sleep(30))
  expect(asked).not.toHaveBeenCalled()
  expect(offer).toBeUndefined()
  await view.rerender(<Chat messages={[first, last]} />)
  await act(() => Bun.sleep(30))
  expect(offer?.id).toBe('m2')
  expect(asked.mock.calls).toEqual([['chat', 'm2']])
  await view.done()
})

test('off, hidden here, without an AI or on an older server: the AI is never asked', async () => {
  const messages = [said('m1', 'agent')]

  for (const state of [
    { version: 1, enabled: false, ai: 'ready' },
    { version: 1, enabled: true, ai: 'missing' },
    { version: 1, enabled: true, ai: 'unsupported' },
    null,
  ] as (ReplySwitch | null)[]) {
    server = state
    const view = await mount(<Chat messages={messages} />)

    await settle()
    await view.done()
  }
  server = { version: 1, enabled: true, ai: 'ready' }
  setShowsNextPrompt('ana', false)
  const hidden = await mount(<Chat messages={messages} />)

  await settle()
  expect(asked).not.toHaveBeenCalled()
  await hidden.done()
}, 15_000)

test('an old message, the person’s own and an empty chat have nothing to answer', () => {
  expect(answerable([])).toBeUndefined()
  expect(answerable([said('m', 'user')])).toBeUndefined()
  expect(answerable([said('m', 'agent', 25 * 60 * 60 * 1000)])).toBeUndefined()
  expect(answerable([said('m', 'agent', 60_000)])).toBe('m')
})

test('each reply fills the box with its own words; Dismiss and Esc only take the row away', async () => {
  const acts: unknown[][] = []
  const shown = { scope: 'chat', id: 'm1', text: 'Qual o prazo?' }
  const view = await mount(
    <NextPromptBar
      offer={shown}
      replies={{ teamId: 'team', id: 'm1', options: ['Qual o prazo?', 'Prefiro a azul'] }}
      idle
      editorRef={createRef()}
      onAct={(...args) => acts.push(args) > 0}
    />,
  )

  expect(view.host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
    'Suggested replies',
  )
  expect(view.host.textContent).not.toContain('These suggestions use your own AI.')
  expect(view.host.textContent?.indexOf(shown.text)).toBeLessThan(
    view.host.textContent!.indexOf('Prefiro a azul'),
  )
  expect(view.button(shown.text)).toBeUndefined()
  expect(view.button('Use')?.getAttribute('aria-label')).toBe(`Use suggestion · ${shown.text}`)
  expect(view.button('Use')?.textContent).toBe('Tab')
  await act(() => view.button('Use')?.click())
  expect(acts).toEqual([[shown, true, shown.text]])
  await act(() => view.button('Prefiro a azul')!.click())
  expect(acts.at(-1)).toEqual([shown, true, 'Prefiro a azul'])
  await act(() => view.button('Dismiss')!.click())
  expect(acts.at(-1)).toEqual([shown, false])
  await view.done()
})

test('Settings says whose AI it uses, follows the server and only changes once the server confirms', async () => {
  server = { version: 1, enabled: false, ai: 'ready' }
  const view = await mount(<ReplySuggestionsPreference teamId="team" />)
  const toggle = () => view.host.querySelector('[role="switch"]') as HTMLElement

  expect(view.host.textContent).toContain('written by the AI you connected with your key')
  expect(view.host.textContent).not.toContain('Connect an AI')
  expect(toggle().getAttribute('aria-checked')).toBe('false')
  refuse = true
  await act(() => toggle().click())
  await act(() => Bun.sleep(10))
  expect(toggle().getAttribute('aria-checked')).toBe('false')
  expect(errors).toEqual(['Could not change suggested replies. Try again.'])
  refuse = false
  await act(() => toggle().click())
  await act(() => Bun.sleep(10))
  expect(toggle().getAttribute('aria-checked')).toBe('true')
  // A v1 server without preferences only offers the original switch.
  expect(view.host.querySelector('textarea')).toBeNull()
  await view.done()
})

test('without an AI, Settings says so and leads to where one is connected', async () => {
  const opened: unknown[] = []

  dom.addEventListener('mexerica:open-settings', (event) =>
    opened.push((event as unknown as CustomEvent).detail),
  )
  server = { version: 1, enabled: false, ai: 'missing' }
  const view = await mount(<ReplySuggestionsPreference teamId="team" />)

  expect(view.host.textContent).toContain('No AI is connected on your computer yet.')
  await act(() => view.button('Connect an AI')!.click())
  expect(opened).toEqual(['device.connectAi'])
  await view.done()
  server = { version: 1, enabled: true, ai: 'unsupported' }
  const plan = await mount(<ReplySuggestionsPreference teamId="team" />)

  expect(plan.host.textContent).toContain('Suggestions do not use subscription plans yet.')
  expect(plan.button('Connect an AI')).toBeDefined()
  await plan.done()
  server = null
  const old = await mount(<ReplySuggestionsPreference teamId="team" />)

  expect(old.host.textContent).toBe('')
  await old.done()
})

test('customization keeps unsaved edits on failure, refreshes the same message on success and resets the prompt to default', async () => {
  const model = { runtimeId: 'mine', model: 'light' }

  server = {
    version: 1,
    enabled: true,
    ai: 'ready',
    revision: 'old',
    models: [{ ...model, label: 'My AI · Light' }],
    preferences: { selection: model, prompt: 'Brief', personalize: true },
  }
  const view = await mount(
    <>
      <Chat messages={[said('fixed', 'agent')]} />
      <ReplySuggestionsPreference teamId="team" />
    </>,
  )

  try {
    await settle()
    expect(asked).toHaveBeenCalledTimes(1)
    expect(view.host.querySelector('[role="combobox"]')?.textContent).toContain('My AI · Light')
    const area = view.host.querySelector('textarea')
    const style = view.host.querySelector('[aria-label="Match my writing style"]') as HTMLElement

    if (!area) throw new Error('Missing instructions')
    expect(area.maxLength).toBe(2000)
    expect(area.value).toBe('Brief')
    await act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        dom.HTMLTextAreaElement.prototype,
        'value',
      )?.set

      if (!setter) throw new Error('Missing value setter')
      setter.call(area, '  ')
      area.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await act(() => style.click())
    await act(() => Bun.sleep(25))
    expect(preferences.mock.calls.at(-1)).toEqual([
      'team',
      { selection: model, prompt: 'Brief', personalize: false },
    ])
    expect(area.value).toBe('  ')
    expect(asked).toHaveBeenCalledTimes(2)
    refuse = true
    await act(() => view.button('Save')?.click())
    await act(() => Bun.sleep(15))
    expect(server.preferences?.prompt).toBe('Brief')
    expect(area.value).toBe('  ')
    expect(errors).toHaveLength(1)
    expect(asked).toHaveBeenCalledTimes(2)
    refuse = false
    await act(() => view.button('Save')?.click())
    await act(() => Bun.sleep(25))
    expect(preferences.mock.calls.at(-1)).toEqual([
      'team',
      { selection: model, prompt: '', personalize: false },
    ])
    expect(asked).toHaveBeenCalledTimes(3)
    expect(area.value).toBe('')
    expect(view.button('Save')).toBeUndefined()
  } finally {
    await view.done()
  }
})

test('a missing saved model never turns into Automatic without the person choosing it', async () => {
  server = {
    version: 1,
    enabled: true,
    ai: 'ready',
    models: [],
    preferences: { selection: { runtimeId: 'gone', model: 'old' }, prompt: '', personalize: false },
  }
  const view = await mount(<ReplySuggestionsPreference teamId="team" />)

  try {
    const picker = view.host.querySelector('[role="combobox"]')

    expect(picker?.textContent).toContain('Selected model unavailable')
    expect(picker?.hasAttribute('disabled')).toBe(false)
    expect(preferences).not.toHaveBeenCalled()
    const style = view.host.querySelector('[aria-label="Match my writing style"]') as HTMLElement

    await act(() => style.click())
    await act(() => Bun.sleep(15))
    expect(preferences.mock.calls.at(-1)).toEqual([
      'team',
      { selection: { runtimeId: 'gone', model: 'old' }, prompt: '', personalize: true },
    ])
    expect(picker?.textContent).toContain('Selected model unavailable')
    expect(view.button('Save')).toBeUndefined()
  } finally {
    await view.done()
  }
})

test('a late write from the previous team cannot replace the new team’s instructions', async () => {
  const original = { selection: null, personalize: false, prompt: 'Team A' }

  server = { version: 1, enabled: true, ai: 'ready', preferences: original }
  const view = await mount(<ReplySuggestionsPreference teamId="A" />)
  const pending = Promise.withResolvers<ReplySwitch>()

  preferences.mockImplementationOnce(() => pending.promise)
  try {
    const style = view.host.querySelector('[aria-label="Match my writing style"]') as HTMLElement

    await act(() => style.click())
    expect(preferences).toHaveBeenCalledTimes(1)
    server = { ...server, preferences: { ...original, prompt: 'Team B' } }
    await view.rerender(<ReplySuggestionsPreference teamId="B" />)
    await act(() => Bun.sleep(15))
    expect(view.host.querySelector('textarea')?.value).toBe('Team B')
    pending.resolve({ version: 1, enabled: true, preferences: { ...original, personalize: true } })
    await act(() => Bun.sleep(15))
    expect(view.host.querySelector('textarea')?.value).toBe('Team B')
  } finally {
    await view.done()
  }
})

test('a dismissed reply does not ask again when the settings change', async () => {
  server = {
    version: 1,
    enabled: true,
    ai: 'ready',
    revision: 'original',
    preferences: { selection: null, prompt: '', personalize: true },
  }
  const view = await mount(
    <>
      <Chat messages={[said('dismissed', 'agent')]} />
      <ReplySuggestionsPreference teamId="team" />
    </>,
  )

  try {
    await settle()
    expect(asked).toHaveBeenCalledTimes(1)
    await act(() =>
      dismissNextPrompt({
        scope: JSON.stringify(['ana', composerDraftKey('team', 'chat')]),
        id: 'dismissed',
        text: 'Qual o prazo?',
      }),
    )
    const style = view.host.querySelector('[aria-label="Match my writing style"]') as HTMLElement

    await act(() => style.click())
    await act(() => Bun.sleep(25))
    expect(preferences).toHaveBeenCalledTimes(1)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(offer).toBeUndefined()
  } finally {
    await view.done()
  }
})

test('the field explains rejected instructions and keeps the draft for correction', async () => {
  server = {
    version: 1,
    enabled: true,
    ai: 'ready',
    preferences: { selection: null, prompt: '', personalize: true },
  }
  const view = await mount(<ReplySuggestionsPreference teamId="team" teamName="Example" />)

  try {
    const area = view.host.querySelector('textarea')
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

    if (!area || !setter) throw new Error('Missing instruction field')
    const type = (value: string) =>
      act(() => {
        setter.call(area, value)
        area.dispatchEvent(new dom.Event('input', { bubbles: true }))
      })

    expect(view.host.textContent).toContain('Team · Example')
    await type('Use private contact information')
    preferences.mockRejectedValueOnce(
      atlasError({ code: 'invalid_reply_instructions', message: 'Rejected' }),
    )
    await act(() => view.button('Save')?.click())
    await act(() => Bun.sleep(15))
    expect(errors).toHaveLength(0)
    expect(area.value).toBe('Use private contact information')
    expect(area.getAttribute('aria-invalid')).toBe('true')
    expect(view.host.querySelector('[role="alert"]')?.textContent).toBe(
      'Remove passwords, keys and email addresses from your instructions.',
    )
    expect(view.button('Save')?.disabled).toBe(true)
    await type('Write briefly')
    expect(view.host.querySelector('[role="alert"]')).toBeNull()
    await act(() => view.button('Save')?.click())
    await act(() => Bun.sleep(15))
    expect(server.preferences?.prompt).toBe('Write briefly')
  } finally {
    await view.done()
  }
})

test('a draft and a background window both prevent a paid request', async () => {
  const messages = [said('background', 'agent')]
  const view = await mount(<Chat messages={messages} empty={false} />)
  const original = dom.document.hasFocus

  try {
    await settle()
    expect(asked).not.toHaveBeenCalled()
    dom.document.hasFocus = () => false
    await act(() => {
      dom.dispatchEvent(new dom.Event('blur'))
    })
    await view.rerender(<Chat messages={messages} />)
    await act(() => Bun.sleep(20))
    expect(asked).not.toHaveBeenCalled()
    dom.document.hasFocus = () => true
    await act(() => {
      dom.dispatchEvent(new dom.Event('focus'))
    })
    await act(() => Bun.sleep(20))
    expect(asked.mock.calls).toEqual([['chat', 'background']])
    await view.rerender(<Chat messages={messages} empty={false} />)
    expect(offer).toBeUndefined()
  } finally {
    dom.document.hasFocus = original
    await view.done()
  }
})

test('prediction choices keep classifiers out of text and confirm the selected connection', async () => {
  const model = { runtimeId: 'local', model: 'small', label: 'Home · Small' }
  const check = { runtimeId: 'work', model: 'judge', label: 'Office · Classifier' }
  const initial: ReplyPreferences = {
    selection: null,
    prompt: 'Brief',
    personalize: true,
    decision: { mode: 'off' },
  }

  server = {
    version: 1,
    enabled: true,
    ai: 'ready',
    preferences: initial,
    models: [model],
    decisionModels: [check, model],
  }
  const view = await mount(<ReplySuggestionsPreference teamId="team" />)
  const choices = () =>
    [...dom.document.querySelectorAll('[role=option]')].filter(
      (option) => !option.closest('[data-closed]'),
    )
  const choose = async (field: string, label: string) => {
    const button = view.button(field)

    expect(button).toBeDefined()
    await act(() => button!.click())
    await act(() => Bun.sleep(25))
    const options = choices().map((option) => option.textContent)

    expect(options).toContain(label)
    expect(options.filter((text) => text === model.label)).toHaveLength(1)
    if (field === 'Text model') expect(options).not.toContain(check.label)
    await act(() =>
      (choices().find((o) => o.textContent === label) as unknown as HTMLElement).click(),
    )
    await act(() => Bun.sleep(30))
  }
  const confirm = async (label: string, action: string) => {
    const dialog = dom.document.querySelector('[role=alertdialog]')

    expect(dialog?.textContent).toContain(label)
    expect(dialog?.textContent).toContain('Share recent messages')
    const button = [...dialog!.querySelectorAll('button')].find((b) => b.textContent === action)

    await act(() => button!.click())
    await act(() => Bun.sleep(30))
  }

  try {
    expect(view.button('Text model')?.textContent).toBe('Same as chat')
    expect(view.button('Decision model')?.textContent).toBe('No separate check')
    await choose('Text model', model.label)
    expect(preferences).not.toHaveBeenCalled()
    await confirm(model.label, 'Cancel')
    expect(preferences).not.toHaveBeenCalled()
    await choose('Decision model', check.label)
    await confirm(check.label, 'Save')
    const decision = { mode: 'model', model: check.model, runtimeId: check.runtimeId }

    expect(preferences.mock.calls.at(-1)).toEqual(['team', { ...initial, decision }])
    await choose('Text model', model.label)
    await confirm(model.label, 'Save')
    const selection = { model: model.model, runtimeId: model.runtimeId }

    expect(preferences.mock.calls.at(-1)).toEqual(['team', { ...initial, selection, decision }])
    await choose('Decision model', 'Same as chat')
    expect(server.preferences?.decision).toEqual({ mode: 'chat' })
    await choose('Text model', 'Same as chat')
    await choose('Decision model', 'No separate check')
    expect(server.preferences).toEqual(initial)
  } finally {
    await view.done()
  }
})
