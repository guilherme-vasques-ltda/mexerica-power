import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { NextPromptCapability } from '../../../shared/mexerica/next-prompt'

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
  IS_REACT_ACT_ENVIRONMENT: true,
})
Object.defineProperty(globalThis, 'navigator', { value: dom.navigator, configurable: true })

const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast')

toast.error = (title: unknown) => toasts.push(title) as never
const { useNextPromptGeneration } = await import('./generation')

const owner = (): NextPromptCapability => ({
  version: 1,
  generationEnabled: true,
  canManageGeneration: true,
  shared: true,
  suggestionId: '7',
})
const guest = () => ({ ...owner(), canManageGeneration: false })

async function mount(node: React.ReactNode) {
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)
  const rerender = (next: React.ReactNode) => act(() => root.render(next))

  await rerender(node)

  return { rerender, done: () => act(() => root.unmount()) }
}

function Probe({
  capability,
  sessionId = 'task',
  out,
}: {
  capability?: NextPromptCapability
  sessionId?: string
  out: { current?: ReturnType<typeof useNextPromptGeneration> }
}) {
  Object.assign(out, {
    current: useNextPromptGeneration({ sessionId, teamId: 'team' }, capability),
  })

  return null
}

test('a refused, malformed or older-server write keeps the switch and says so in a localized toast', async () => {
  const out: { current?: ReturnType<typeof useNextPromptGeneration> } = {}

  writes = []
  toasts.length = 0
  reply = async () => {
    throw new Error('Only the task owner can change suggestion generation')
  }
  const view = await mount(<Probe capability={owner()} out={out} />)

  try {
    expect(await act(() => out.current!.setEnabled(false))).toBe(false)
    expect(out.current!.enabled).toBe(true)
    reply = async () => ({ version: 1, generationEnabled: true })
    expect(await act(() => out.current!.setEnabled(false))).toBe(false)
    expect(out.current!.enabled).toBe(true)
    expect(toasts).toEqual([
      'Could not change suggestions for this Task. Try again.',
      'Could not change suggestions for this Task. Try again.',
    ])
    await view.rerender(<Probe capability={undefined} out={out} />)
    expect(out.current!.canManage).toBe(false)
    expect(await act(() => out.current!.setEnabled(false))).toBe(false)
    await view.rerender(<Probe capability={guest()} out={out} />)
    expect(out.current!.canManage).toBe(false)
    expect(await act(() => out.current!.setEnabled(false))).toBe(false)
    expect(writes).toHaveLength(2)
  } finally {
    await view.done()
  }
})

test('a write that finishes after switching conversations does not change the new one', async () => {
  const out: { current?: ReturnType<typeof useNextPromptGeneration> } = {}
  let resolve: (value: unknown) => void = () => {}

  toasts.length = 0
  reply = () =>
    new Promise((r) => {
      resolve = r
    })
  const view = await mount(<Probe capability={owner()} out={out} />)

  try {
    let pending: Promise<boolean> = Promise.resolve(false)

    await act(() => {
      pending = out.current!.setEnabled(false)
    })
    await view.rerender(<Probe capability={owner()} sessionId="other" out={out} />)
    await act(async () => resolve({ version: 1, generationEnabled: false }))
    expect(await pending).toBe(false)
    expect(out.current!.enabled).toBe(true)
    expect(toasts).toEqual([])
  } finally {
    await view.done()
  }
})
