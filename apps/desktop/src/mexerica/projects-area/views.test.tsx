// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AreaGroupView, AreaTask } from './model'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    options: { value: string; label: string }[]
    onValueChange: (v: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map((o) => createElement('option', { key: o.value, value: o.value }, o.label)),
    ),
}))
mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))
const { GroupBoard, StateBoard, TaskCards, ViewSwitch } = await import('./views')
const { WhoCell } = await import('./parts')
const { useAreaView } = await import('./view-state')

const G = '22222222-2222-2222-2222-222222222222'
const task = (ref: string, state: AreaTask['state'], extra: Partial<AreaTask> = {}): AreaTask => ({
  ref,
  title: ref,
  state,
  who: 'Codex',
  lastActivityAt: null,
  source: 'native',
  ...extra,
})

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('by state: waiting first; stopped and failed only when they have tasks; no dragging', async () => {
  const view = await render(
    createElement(StateBoard, {
      tasks: [task('task:a', 'done'), task('task:b', 'waiting')],
      now: 0,
      onAct: () => {},
    }),
  )

  try {
    const columns = [...view.container.querySelectorAll('section')].map((s) =>
      s.getAttribute('data-state'),
    )

    assert.deepEqual(columns, ['waiting', 'working', 'done'])
    assert.equal(view.container.querySelector('[draggable="true"]'), null)
  } finally {
    await view.close()
  }
  const full = await render(
    createElement(StateBoard, { tasks: [task('task:c', 'failed')], now: 0, onAct: () => {} }),
  )

  try {
    assert.deepEqual(
      [...full.container.querySelectorAll('section')].map((s) => s.getAttribute('data-state')),
      ['waiting', 'working', 'done', 'failed'],
    )
  } finally {
    await full.close()
  }
})

test('by group: dropping a card in another column only moves it there; the button does too', async () => {
  const moves: unknown[][] = []
  const views: AreaGroupView[] = [
    { id: G, name: 'Front end', tasks: [task('task:a', 'working')] },
    { id: null, name: 'Loose', tasks: [task('task:b', 'done')] },
  ]
  const view = await render(
    createElement(GroupBoard, {
      views,
      now: 0,
      onAct: () => {},
      onMove: (t: AreaTask, to: string | null) => moves.push([t.ref, to]),
    }),
  )

  try {
    const [front, loose] = [...view.container.querySelectorAll('section')]
    const data = new Map<string, string>()
    const transfer = {
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? '',
    }
    const card = front!.querySelector('article')!
    const fire = (target: Element, type: string) => {
      const event = new dom.Event(type, { bubbles: true, cancelable: true })

      Object.defineProperty(event, 'dataTransfer', { value: transfer })
      target.dispatchEvent(event as never)
    }

    await act(() => fire(card, 'dragstart'))
    await act(() => fire(loose!, 'dragover'))
    await act(() => fire(loose!, 'drop'))
    assert.deepEqual(moves, [['task:a', null]])
    await act(() => fire(front!, 'drop'))
    assert.equal(moves.length, 1)
    const select = loose!.querySelector('select')!

    select.value = G
    await act(() => select.dispatchEvent(new dom.Event('change', { bubbles: true }) as never))
    assert.deepEqual(moves.at(-1), ['task:b', G])
  } finally {
    await view.close()
  }
})

test('cards give each task its state, who does it and its one action', async () => {
  const acted: string[] = []
  const view = await render(
    createElement(TaskCards, {
      tasks: [task('task:a', 'waiting')],
      now: 0,
      onAct: (t: AreaTask) => acted.push(t.ref),
    }),
  )

  try {
    assert.match(view.container.textContent ?? '', /Waiting for you/)
    const reply = [...view.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Reply',
    )!

    await act(() => reply.click())
    assert.deepEqual(acted, ['task:a'])
  } finally {
    await view.close()
  }
})

test('who does it: the Bot with its face and the agent as a detail, or the captain of Capy', async () => {
  const bot = await render(
    createElement(WhoCell, {
      task: task('task:a', 'working', { who: 'Nina', bot: { id: 'bot-1' }, runtime: 'Codex' }),
    }),
  )

  try {
    assert.ok(bot.container.querySelector('[data-face="Nina"]'))
    assert.match(bot.container.textContent ?? '', /NinaCodex/)
  } finally {
    await bot.close()
  }
  const capy = await render(
    createElement(WhoCell, {
      task: task('capy:x:y', 'working', {
        who: 'Mexerica Powers',
        source: 'capy',
        runtime: 'Capy',
      }),
    }),
  )

  try {
    assert.match(capy.container.textContent ?? '', /CaMexerica Powers/)
  } finally {
    await capy.close()
  }
})

test('the list opens first and the chosen view is kept', async () => {
  localStorage.removeItem('mexerica.projects.view')
  let current = ''
  let pick: (v: 'list' | 'cards' | 'board') => void = () => {}
  const Probe = () => {
    const [view, setView] = useAreaView()

    current = view
    pick = setView

    return createElement(ViewSwitch, { view, onChange: setView })
  }
  const view = await render(createElement(Probe))

  try {
    assert.equal(current, 'list')
    await act(() => pick('board'))
    assert.equal(localStorage.getItem('mexerica.projects.view'), 'board')
    assert.equal(view.container.querySelector('button[aria-pressed="true"]')?.textContent, 'Board')
  } finally {
    await view.close()
  }
})

test('the group board shows the grip, says how to drag until the first move, and folds long columns', async () => {
  localStorage.removeItem('mexerica.projects.dragHint')
  const moves: unknown[][] = []
  const many = Array.from({ length: 11 }, (_, i) => task(`task:${String(i)}`, 'done'))
  const views = [
    { id: G, name: 'Front end', tasks: many },
    { id: null, name: 'Loose', tasks: [task('task:x', 'working')] },
  ]
  const board = () =>
    createElement(GroupBoard, {
      views,
      now: 0,
      onAct: () => {},
      onMove: (t: AreaTask, to: string | null) => moves.push([t.ref, to]),
    })
  const view = await render(board())

  try {
    assert.match(view.container.textContent ?? '', /Drag a task to change its group\./)
    assert.equal(view.container.querySelectorAll('.projects-grip').length, 9)
    const more = [...view.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'See 3 more',
    )!

    await act(() => more.click())
    assert.equal(view.container.querySelectorAll('article').length, 12)
    const [front] = [...view.container.querySelectorAll('section')]
    const drop = new dom.Event('drop', { bubbles: true }) as unknown as {
      dataTransfer: { getData: () => string }
    }

    drop.dataTransfer = { getData: () => 'task:x' }
    await act(() => front!.dispatchEvent(drop as never))
    assert.deepEqual(moves, [['task:x', G]])
    assert.doesNotMatch(view.container.textContent ?? '', /Drag a task/)
  } finally {
    await view.close()
  }
  const again = await render(board())

  try {
    assert.doesNotMatch(again.container.textContent ?? '', /Drag a task/)
  } finally {
    await again.close()
  }
})
