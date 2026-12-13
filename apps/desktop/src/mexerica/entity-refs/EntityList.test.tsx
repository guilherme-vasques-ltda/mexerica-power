import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { EntityRef, ResolvedEntityRef } from '../../api/entity-ref-types'

const known = new Map<string, ResolvedEntityRef>()
const seen = (kind: 'todo' | 'decision', id: string, status: string): ResolvedEntityRef => ({
  kind,
  id,
  accessible: true,
  title: id,
  status,
  target: { sessionId: 's1' },
})

known.set('todo:t1', seen('todo', 't1', 'done'))
for (const id of ['d1', 'd2', 'd3', 'd4'])
  known.set(`decision:${id}`, seen('decision', id, 'pending'))

mock.module('../../lib/query/entityRefs', () => ({
  entityRefQuery: (teamId: string, ref: EntityRef) => ({
    queryKey: ['team', teamId, 'entity-ref', ref.kind, ref.id],
    queryFn: () =>
      Promise.resolve(known.get(`${ref.kind}:${ref.id}`) ?? { ...ref, accessible: false }),
    retry: false,
  }),
}))

const { EntityList } = await import('./EntityList')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)))

test('questions lead, the rest opens in the post with its hidden questions counted, and Reply only opens', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const opened: string[] = []
  const buttons = () => [...container.querySelectorAll('button')] as unknown as HTMLElement[]

  try {
    const refs: EntityRef[] = [
      { kind: 'todo', id: 't1' },
      ...['d1', 'd2', 'd3', 'd4'].map((id) => ({ kind: 'decision' as const, id })),
    ]

    await act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(EntityList, {
            teamId: 'team',
            refs,
            onOpen: (entity: { id: string }) => opened.push(entity.id),
          }),
        ),
      ),
    )
    await settle()
    assert.deepEqual(
      buttons().map((button) => button.textContent),
      [
        'd1Inbox·Needs your replyReply',
        'd2Inbox·Needs your replyReply',
        'd3Inbox·Needs your replyReply',
        'Show 2 more items · 1 question waiting',
      ],
    )
    const toggle = buttons().at(-1) as HTMLElement

    assert.equal(toggle.getAttribute('aria-expanded'), 'false')
    act(() => toggle.click())
    await settle()
    assert.equal(toggle.getAttribute('aria-expanded'), 'true')
    assert.equal(toggle.textContent, 'Show less')
    assert.deepEqual(
      buttons()
        .slice(3, 5)
        .map((button) => button.textContent?.slice(0, 2)),
      ['d4', 't1'],
    )
    assert.equal(dom.document.activeElement, buttons()[3])
    act(() => buttons()[0]?.click())
    assert.deepEqual(opened, ['d1'])
    act(() => toggle.click())
    await settle()
    assert.equal(buttons().length, 4)
    assert.equal(dom.document.activeElement, toggle)
  } finally {
    act(() => root.unmount())
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
})
