import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef } from 'react'

import type { NextPromptCapability } from '../../../shared/mexerica/next-prompt'
import type { UserInfo } from '../../types'

const toasts: unknown[] = []

const dom = new Window()
let writes: [string, string, boolean][] = []
let reply: (enabled: boolean) => Promise<unknown> = async (enabled) => ({
  version: 1,
  generationEnabled: enabled,
})

Object.assign(dom, {
  api: {
    agentSetNextPromptGeneration: (sessionId: string, teamId: string, enabled: boolean) => {
      writes.push([sessionId, teamId, enabled])

      return reply(enabled)
    },
  },
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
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

toast.error = (title: unknown) => toasts.push(title) as never
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { NextPromptBar } = await import('./NextPromptBar')
const { NextPromptPreference } = await import('./NextPromptPreference')
const { showsNextPrompt } = await import('./preference')

const session = { sessionId: 'task', teamId: 'team' }
const owner = (generationEnabled = true): NextPromptCapability => ({
  version: 1,
  generationEnabled,
  canManageGeneration: true,
  shared: true,
  suggestionId: '7',
})
const guest = (generationEnabled = true) => ({
  ...owner(generationEnabled),
  canManageGeneration: false,
})
const offer = { scope: 'task', id: '7', text: 'Rodar os testes de novo' }

async function mount(node: React.ReactNode, user = 'ana') {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  const rerender = (next: React.ReactNode) =>
    act(() =>
      root.render(
        <CurrentUserContext.Provider value={{ id: user } as UserInfo}>
          {next}
        </CurrentUserContext.Provider>,
      ),
    )

  await rerender(node)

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

test('Use and Dismiss act on the offer, return focus to the editor and keep Esc inside the composer', async () => {
  const editor = createRef<HTMLDivElement>()
  const onAct = mock((_offer: typeof offer, _insert: boolean) => true)
  const outside = mock(() => {})
  const editorEl = dom.document.createElement('div')

  editorEl.tabIndex = 0
  dom.document.body.append(editorEl)
  ;(editor as { current: HTMLDivElement | null }).current = editorEl as unknown as HTMLDivElement
  dom.document.addEventListener('keydown', outside)
  const view = await mount(
    <NextPromptBar
      offer={offer}
      capability={guest()}
      session={session}
      idle
      editorRef={editor}
      onAct={onAct}
    />,
  )

  try {
    const group = view.host.querySelector('[role="group"]')!

    expect(group.getAttribute('aria-label')).toBe('Suggested next message')
    expect(group.textContent).toContain('Rodar os testes de novo')
    await act(() => view.button('Use')!.click())
    expect(onAct.mock.calls.at(-1)).toEqual([offer, true])
    expect(dom.document.activeElement).toBe(editorEl as never)
    view.button('Dismiss')!.focus()
    await act(() => view.button('Dismiss')!.click())
    expect(onAct.mock.calls.at(-1)).toEqual([offer, false])
    expect(dom.document.activeElement).toBe(editorEl as never)
    view
      .button('Use')!
      .dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(onAct.mock.calls.at(-1)).toEqual([offer, false])
    expect(outside).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  } finally {
    dom.document.removeEventListener('keydown', outside)
    await view.done()
  }
})

test('only the manager sees the "off in this Task" line, and it turns on only after the server confirms', async () => {
  writes = []
  let resolve: (value: unknown) => void = () => {}

  reply = () =>
    new Promise((r) => {
      resolve = r
    })
  const editor = createRef<HTMLDivElement>()
  const guestView = await mount(
    <NextPromptBar
      offer={null}
      capability={guest(false)}
      session={session}
      idle
      editorRef={editor}
      onAct={() => false}
    />,
  )

  expect(guestView.host.textContent).toBe('')
  await guestView.done()
  const view = await mount(
    <NextPromptBar
      offer={null}
      capability={owner(false)}
      session={session}
      idle
      editorRef={editor}
      onAct={() => false}
    />,
  )

  try {
    expect(view.host.textContent).toContain('Next-message suggestions are off in this Job.')
    await act(() => view.button('Turn on')!.click())
    expect(view.host.textContent).toContain('Saving…')
    await act(() => view.button('Saving…')!.click())
    expect(writes).toEqual([['task', 'team', true]])
    await act(async () => resolve({ version: 1, generationEnabled: true }))
    expect(view.host.textContent).toBe('')
  } finally {
    await view.done()
  }
})

test('the Settings switch hides suggestions only for this account and explains it', async () => {
  const view = await mount(<NextPromptPreference />, 'bia')

  try {
    expect(view.host.textContent).toContain('does not change what others see or reduce AI use')
    const toggle = view.host.querySelector('[role="switch"]') as HTMLElement

    await act(() => toggle.click())
    expect(showsNextPrompt('bia')).toBe(false)
    expect(showsNextPrompt('ana')).toBe(true)
    await act(() => toggle.click())
    expect(showsNextPrompt('bia')).toBe(true)
  } finally {
    await view.done()
  }
})

test('the options menu explains showing versus generating and offers generation only to the manager', async () => {
  const editor = createRef<HTMLDivElement>()
  const open = async (capability: NextPromptCapability) => {
    const view = await mount(
      <NextPromptBar
        offer={offer}
        capability={capability}
        session={session}
        idle
        editorRef={editor}
        onAct={() => true}
      />,
    )
    const trigger = view.host.querySelector('[aria-label="Suggestion options"]') as HTMLElement

    await act(async () => trigger.click())
    const text = dom.document.body.textContent ?? ''

    await view.done()

    return text
  }

  const managed = await open(owner())
  const shared = await open(guest())

  expect(managed).toContain('Show on this device')
  expect(managed).toContain('Generate in this Job')
  expect(managed).toContain('stops new suggestions for everyone in this Job')
  expect(shared).toContain('Show on this device')
  expect(shared).toContain('does not change what others see or reduce AI use')
  expect(shared).not.toContain('Generate in this Job')
})
