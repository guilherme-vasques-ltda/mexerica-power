import assert from 'node:assert/strict'

import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { LinearAccountView, LinearStatus } from '../../../shared/mexerica/linear'

type Call = { name: string; args: unknown[] }
const calls: Call[] = []

export function mockTaskModules(mock: {
  module: (path: string, factory: () => Record<string, unknown>) => unknown
}) {
  mock.module('../../components/ui/toast', () => ({
    toast: { error: () => undefined, apiError: () => undefined, success: () => undefined },
  }))
  mock.module('../../views/openOnLinear.ts', () => ({
    openOnLinear: (url: string) => calls.push({ name: 'openLinear', args: [url] }),
  }))
  mock.module('../../components/ui/select.tsx', () => ({
    AppSelect: (props: {
      value: string
      options: { value: string; label: string }[]
      ariaLabel?: string
      id?: string
      disabled?: boolean
      onValueChange: (value: string) => void
    }) =>
      createElement(
        'select',
        {
          id: props.id,
          'aria-label': props.ariaLabel,
          value: props.value,
          disabled: props.disabled,
          onChange: (event: { currentTarget: { value: string } }) =>
            props.onValueChange(event.currentTarget.value),
        },
        props.options.map((option) =>
          createElement('option', { key: option.value, value: option.value }, option.label),
        ),
      ),
  }))
}

export const refuse = (code: string) =>
  new Error(
    `Error invoking remote method: __ATLAS_API_ERROR__${JSON.stringify({ code, message: '' })}`,
  )

export const account = (id: string, source: LinearAccountView['source']): LinearAccountView => ({
  id,
  source,
  name: id,
  linearUser: null,
  organization: null,
  tokenTail: null,
  status: 'active',
  canManage: true,
  bots: [],
  newBots: [],
  createdAt: '2026-12-19T00:00:00.000Z',
})

export const status = (accounts: LinearAccountView[], linkedTask = true): LinearStatus => ({
  version: 1,
  enabled: true,
  capabilities: {
    accounts: true,
    keys: true,
    oauth: true,
    workspace: true,
    grants: true,
    tools: true,
    projectLinks: true,
    links: true,
    ...(linkedTask ? { linkedTask: 1 as const } : {}),
  },
  accounts,
})

export const draft = (bots = [{ id: 'b1', name: 'Mike' }]) => ({
  kind: 'draft',
  draft: 'signed-draft',
  identifier: 'POM-1',
  audience: 'only-you',
  moveIssue: true,
  projects: [
    { id: 'p1', name: 'Loja' },
    { id: 'p2', name: 'Site' },
  ],
  bots,
})

let current: LinearStatus = status([account('oauth:a', 'oauth')])
let previews: (() => unknown)[] = []
let confirms: (() => unknown)[] = []

export const started = (linear = 'updated') => ({ kind: 'started', sessionId: 's1', linear })
const next = (queue: (() => unknown)[], fallback: unknown) => {
  const answer = queue.shift()

  return answer ? answer() : fallback
}

export const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

const windowApi = {
  mexericaLinearList: () => Promise.resolve(current),
  mexericaLinearTaskPreview: async (...args: unknown[]) => {
    calls.push({ name: 'preview', args })
    await wait(0)

    return next(previews, draft())
  },
  mexericaLinearTaskConfirm: async (...args: unknown[]) => {
    calls.push({ name: 'confirm', args })
    await wait(0)

    return next(confirms, started())
  },
}

export async function render(
  options: {
    status?: LinearStatus
    previews?: (() => unknown)[]
    confirms?: (() => unknown)[]
  } = {},
) {
  current = options.status ?? status([account('oauth:a', 'oauth')])
  previews = options.previews ?? []
  confirms = options.confirms ?? []
  calls.length = 0
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { LinearTaskAction } = await import('./LinearTaskDialog')
  const { queryClient } = await import('../../lib/query/client')
  const { createRoot } = await import('react-dom/client')

  queryClient.clear()
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(LinearTaskAction, {
        teamId: 'team',
        bindingId: 'binding',
        identifier: 'POM-1',
        title: 'Entrega',
        url: 'https://linear.app/pomar/issue/POM-1',
        onOpenTask: (sessionId: string) => calls.push({ name: 'openTask', args: [sessionId] }),
      }),
    )
    await wait()
  })
  const doc = dom.document
  const text = () => doc.body.textContent
  const button = (label: string) =>
    [...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === label) as
      HTMLButtonElement | undefined
  const click = async (label: string) => {
    const since = Date.now()

    while (!button(label) && Date.now() - since < 2000) await act(() => wait(10))
    const found = button(label)

    assert.ok(found, `button ${label}`)
    await act(async () => {
      found.click()
      await wait()
    })
  }
  const textarea = () => doc.querySelector('textarea') as unknown as HTMLTextAreaElement
  const change = async (element: HTMLTextAreaElement | HTMLSelectElement, value: string) => {
    await act(async () => {
      let proto = Object.getPrototypeOf(element) as object | null

      while (proto && !Object.getOwnPropertyDescriptor(proto, 'value'))
        proto = Object.getPrototypeOf(proto) as object | null
      Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, value)
      const kind = element.tagName === 'SELECT' ? 'change' : 'input'

      element.dispatchEvent(new dom.Event(kind, { bubbles: true }) as never)
      await wait()
    })
  }
  const key = async (init: Record<string, unknown>) => {
    await act(async () => {
      textarea().dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }) as never,
      )
      await wait()
    })
  }
  const submit = async () => {
    const found = [...doc.querySelectorAll('button')].filter(
      (b) => b.textContent.trim() === 'Start task',
    )

    await act(async () => {
      ;(found.at(-1) as unknown as HTMLElement).click()
      await wait()
    })
  }
  const named = (name: string) => calls.filter((call) => call.name === name)

  return {
    doc,
    text,
    button,
    click,
    textarea,
    change,
    key,
    named,
    submit,
    unmount: () => act(() => root.unmount()),
  }
}
