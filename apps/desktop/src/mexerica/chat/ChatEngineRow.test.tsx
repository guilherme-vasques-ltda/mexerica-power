import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { chatEngine, withEngine } from './chatEngine'
import { ChatEngineRow } from './ChatEngineRow'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'

const control: RuntimeControl = {
  value: { id: 'runtime-1', provider: 'claude-code', label: 'Claude Code on a laptop' },
  options: [],
  onSelect: () => {},
}

test('the model picker offers the runtime only where the composer can change it', () => {
  const open = () => {}

  assert.equal(chatEngine(undefined, open), undefined)
  assert.equal(chatEngine({ ...control, value: null }, open), undefined, 'no runtime yet')
  assert.equal(chatEngine({ ...control, statusOnly: true }, open), undefined, 'only reported')
  assert.equal(chatEngine({ ...control, onSelect: undefined }, open), undefined, 'nothing to pick')
  assert.deepEqual(chatEngine(control, open), { control, onOpen: open })
})

test('the composer hands the picker its runtime, opening the runtime list', () => {
  const picker = { open: false } as never
  const opened: boolean[] = []
  const offered = withEngine(picker, control, (open) => opened.push(open))

  assert.equal(offered.engine?.control, control)
  offered.engine?.onOpen()
  assert.deepEqual(opened, [true])
  assert.equal(
    withEngine(picker, { ...control, statusOnly: true }, () => {}),
    picker,
  )
})

test('the runtime row names it and, pressed, closes the models and opens the runtimes', async () => {
  const dom = new Window()
  const values = { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  Object.assign(globalThis, values)
  const { createRoot } = await import('react-dom/client')
  const steps: string[] = []
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(
        <ChatEngineRow
          engine={{ control, onOpen: () => steps.push('runtimes') }}
          onLeave={() => steps.push('models closed')}
        />,
      ),
    )
    const row = container.querySelector('button')

    assert.equal(row?.getAttribute('aria-label'), 'Switch runtime')
    assert.match(row?.textContent ?? '', /Where it runs.*Claude Code on a laptop/u)
    await act(() => (row as unknown as HTMLButtonElement).click())
    assert.deepEqual(steps, ['models closed', 'runtimes'])
  } finally {
    await act(() => root.unmount())
    for (const [key, descriptor] of original)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete (globalThis as Record<string, unknown>)[key]
    await dom.happyDOM.close()
  }
})
