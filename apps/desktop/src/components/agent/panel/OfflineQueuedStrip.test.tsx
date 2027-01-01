import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'

import { pageAccess } from '../../../../shared/mexerica/page-access'

import { OfflineQueuedStrip } from './OfflineQueuedStrip'

import type { OutboxItem } from '../../../../shared/mexerica/offline-outbox'

const item = (id: string, more: Partial<OutboxItem> = {}): OutboxItem => ({
  id,
  sessionId: 's1',
  text: `Fixture ${id}`,
  files: [],
  state: 'offline',
  ...more,
})
const show = (items: OutboxItem[], offline = false) =>
  renderToStaticMarkup(
    <OfflineQueuedStrip items={items} offline={offline} onDiscard={() => {}} onTry={() => {}} />,
  )

test('the local queue distinguishes waiting messages from uncertain delivery', () => {
  const html = show([item('one', { state: 'unconfirmed' }), item('two')])

  expect(html).toContain('Delivery unconfirmed')
  expect(html).toContain('Waiting for connection')
  expect(html).toContain('Queued on this device')
  expect(html).toContain('Try now')
  expect(html).toContain('Cancel')
})

test('files show their names and how much of them is up', () => {
  const html = show([item('one', { text: '', files: ['plan.pdf', 'demo.mov'], progress: 42 })])

  expect(html).toContain('plan.pdf, demo.mov')
  expect(html).toContain('42%')
})

test('a refused message says so, and offline only Cancel works', () => {
  const html = show([item('one', { state: 'failed' })], true)

  expect(html).toContain('Message not sent')
  expect(html.match(/ disabled=""/g)?.length).toBe(1)
})

test('a message the AI cannot take yet says it goes by itself, until the tries run out', () => {
  const waiting = 'Waiting for the AI to be ready. The message goes out by itself.'

  expect(show([item('one', { busy: true })])).toContain(waiting)
  // Its try is under way: still the same wait for its person.
  expect(show([item('one', { state: 'unconfirmed', busy: true })])).toContain(waiting)
  expect(show([item('one', { busy: true })], true)).toContain('Waiting for connection')
  expect(show([item('one', { state: 'failed', busy: true })])).toContain(
    'Your message was not sent. Send it again.',
  )
})

test('what was written after it waits for the AI too, in that conversation only', () => {
  const count = (items: OutboxItem[]) => show(items).match(/Waiting for the AI/g)?.length ?? 0

  expect(count([item('one', { busy: true }), item('two')])).toBe(2)
  expect(count([item('one', { busy: true }), item('two', { sessionId: 's2' })])).toBe(1)
  expect(count([item('one', { busy: true, state: 'failed' }), item('two')])).toBe(0)
})

test('opening the oldest message while offline reads only that message and the queue count follows deliveries', () => {
  const dom = new Window()
  const globals: Record<string, unknown> = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const key of Object.getOwnPropertyNames(dom))
    if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
  const saved = Object.keys(globals).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  )

  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  const root = createRoot(dom.document.body as unknown as HTMLElement)
  const sends: string[] = []
  const cancels: string[] = []
  const first = 'Review the campaign budget before Tuesday.\nUse the approved estimate.'
  const second = 'Review the campaign budget before Tuesday.\nUse the draft estimate.'
  const items = [
    item('one', { state: 'unconfirmed', text: first, files: ['approved.pdf'] }),
    item('two', { text: second }),
    item('three', { state: 'failed' }),
  ]
  const render = (pending: OutboxItem[]) =>
    act(() =>
      root.render(
        <OfflineQueuedStrip
          items={pending}
          offline
          onDiscard={(id) => cancels.push(id)}
          onTry={(id) => sends.push(id)}
        />,
      ),
    )
  const click = (label: string) =>
    act(() => {
      const button = [...dom.document.querySelectorAll('button')].find(
        (node) => node.textContent === label,
      )

      expect(button).toBeDefined()
      button!.click()
    })
  const expanded = () => dom.document.querySelector('.whitespace-pre-wrap')?.textContent

  try {
    render(items)
    expect(dom.document.body.textContent).toContain('Queued on this device · 3')
    click('View first pending message')
    expect(expanded()).toBe(first)
    click('View message')
    expect(expanded()).toBe(second)
    expect(sends).toEqual([])
    expect(cancels).toEqual([])

    render([items[2]!])
    expect(expanded()).toBeUndefined()
    expect(dom.document.body.textContent).toContain('Queued on this device · 1')
    render([])
    expect(dom.document.body.textContent).toBe('')
  } finally {
    act(() => root.unmount())
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
})

test('with the page’s access ended, a message that did not go says it was not sent', () => {
  pageAccess.report(true)
  const html = show([item('one'), item('two', { state: 'unconfirmed' })])

  pageAccess.report(false)
  expect(html).toContain('Message not sent')
  expect(html).toContain('Delivery unconfirmed')
  expect(html).not.toContain('Waiting for connection')
})
