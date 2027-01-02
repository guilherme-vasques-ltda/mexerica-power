import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ReactNode } from 'react'

const dom = new Window()

mock.module('posthog-js', () => ({ default: {} }))
for (const key of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event'] as const)
  Object.defineProperty(globalThis, key, { configurable: true, value: dom[key] })
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true })

const base = {
  runtimeId: 'r',
  deviceId: 'd',
  name: 'Base computer',
  state: 'asleep',
  hours: 2.17,
  lastTaskId: 's',
}
let availability: Record<string, unknown>
const asked = mock(async (_team: string, op: { kind: string }) => ({
  ok: true,
  value:
    op.kind === 'cloudWorkStatus' ? { availability, work: [], canSend: true } : { accepted: true },
}))
const remove = mock(async () => ({ ok: true }))

Object.assign(dom, { api: { mexericaProjects: asked, deviceRemove: remove } })
mock.module('../../components/ui/alert-dialog', () => ({
  AppAlertDialog: (props: {
    open: boolean
    onConfirm: () => Promise<void>
    onClose: () => void
    confirmLabel: string
  }) =>
    props.open ? (
      <button onClick={() => void props.onConfirm().then(props.onClose, () => {})}>
        {props.confirmLabel}
      </button>
    ) : null,
}))
mock.module('../../components/ui/menu', () => {
  const Plain = ({ children }: { children?: ReactNode }) => <div>{children}</div>

  return {
    Menu: Plain,
    MenuContent: Plain,
    MenuTrigger: Plain,
    MenuSeparator: () => null,
    MenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
      <button onClick={onClick}>{children}</button>
    ),
  }
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { AddAgentChoices } = await import('../../views/settings/AddAgentChoice')
const { CloudBaseSection } = await import('./CloudBaseSection')

async function withView(node: ReactNode, run: (view: HTMLElement) => Promise<void> | void) {
  const view = document.createElement('div')

  document.body.append(view)
  const root = createRoot(view)

  queryClient.clear()
  asked.mockClear()
  remove.mockClear()
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider value={{ id: 'ana', name: 'Ana' } as never}>
          {node}
        </CurrentUserContext.Provider>
      </QueryClientProvider>,
    ),
  )
  await act(async () => new Promise((done) => setTimeout(done, 5)))
  try {
    await run(view)
  } finally {
    await act(async () => root.unmount())
    view.remove()
  }
}

const button = (view: Element, text: string) =>
  [...view.querySelectorAll('button')].find((item) => item.textContent?.includes(text))
const press = (view: Element, text: string) =>
  act(async () => {
    const found = button(view, text)

    assert.ok(found, text)
    found.click()
  })
const choices = (footer: HTMLElement, done = mock()) => (
  <AddAgentChoices
    teamId="team"
    boxAvailable={false}
    footer={footer}
    onCloud={() => {}}
    onJoin={() => {}}
    onCancel={done}
  />
)
const created = () => asked.mock.calls.filter(([, op]) => op.kind === 'cloudWorkCreateBase')

test('a base is made only after the person chooses it and confirms', async () => {
  availability = { available: true, hoursLeft: 6.34 }
  const footer = document.createElement('div')
  const done = mock()

  await withView(choices(footer, done), async (view) => {
    assert.equal(button(footer, 'Create base computer'), undefined)
    await press(view, 'Base computer in Mexerica Cloud')
    assert.match(view.textContent ?? '', /6 hr 20 min left this month/u)
    assert.equal(created().length, 0)
    await press(footer, 'Create base computer')
    assert.deepEqual(created()[0]?.[1], { kind: 'cloudWorkCreateBase', name: 'Base computer' })
    assert.equal(done.mock.calls.length, 1)
  })
})

test('it is not offered twice, nor where the cloud is off or outside the plan', async () => {
  const off = [
    { available: true, hoursLeft: 6, base },
    { available: true, hoursLeft: 6, baseElsewhere: true },
    { available: false, reason: 'off', hoursLeft: 0 },
    { available: false, reason: 'no_plan', hoursLeft: 0 },
  ]

  for (availability of off)
    await withView(choices(document.createElement('div')), (view) =>
      assert.equal(button(view, 'Base computer in Mexerica Cloud'), undefined),
    )
})

test('without hours it cannot be made, and says why', async () => {
  availability = { available: false, reason: 'no_hours', hoursLeft: 0 }
  const footer = document.createElement('div')

  await withView(choices(footer), async (view) => {
    await press(view, 'Base computer in Mexerica Cloud')
    assert.match(view.textContent ?? '', /used its Mexerica Cloud hours/u)
    assert.equal(button(footer, 'Create base computer')?.disabled, true)
  })
})

test('removing it asks first', async () => {
  availability = { available: true, hoursLeft: 6, base }
  await withView(<CloudBaseSection teamId="team" onChanged={() => {}} />, async (view) => {
    assert.match(view.textContent ?? '', /Asleep/u)
    assert.match(view.textContent ?? '', /2 hr 10 min/u)
    await press(view, 'Remove')
    assert.equal(remove.mock.calls.length, 0)
    await press(view, 'Remove and delete files')
    assert.deepEqual(remove.mock.calls, [['d', 'team']] as never)
  })
})

test('who left its team can only remove it', async () => {
  availability = { available: true, hoursLeft: 6, base: { ...base, left: true } }
  await withView(
    <CloudBaseSection teamId="team" onChanged={() => {}} onOpenConversation={() => {}} />,
    (view) => {
      assert.match(view.textContent ?? '', /no longer in its team/u)
      assert.equal(button(view, 'Rename'), undefined)
      assert.equal(button(view, 'Open last Task'), undefined)
      assert.ok(button(view, 'Remove'))
    },
  )
})

test('a removal that fails stays open to try again', async () => {
  availability = { available: true, hoursLeft: 6, base }
  remove.mockImplementationOnce(async () => {
    throw new Error('offline')
  })
  await withView(<CloudBaseSection teamId="team" onChanged={() => {}} />, async (view) => {
    await press(view, 'Remove')
    await press(view, 'Remove and delete files')
    assert.ok(button(view, 'Remove and delete files'))
    await press(view, 'Remove and delete files')
    assert.equal(remove.mock.calls.length, 2)
    assert.equal(button(view, 'Remove and delete files'), undefined)
  })
})

test('without the cloud status it still shows the base, says so and offers a retry', async () => {
  queryClient.setDefaultOptions({ queries: { retry: false } })
  asked.mockImplementation(async () => ({ ok: false, status: 400, message: 'no' }) as never)
  const device = { deviceId: 'd', label: 'Mine', platform: 'linux' }

  await withView(
    <CloudBaseSection teamId="team" device={device} onChanged={() => {}} />,
    async (view) => {
      await act(async () => new Promise((done) => setTimeout(done, 20)))
      assert.match(view.textContent ?? '', /Mine/u)
      assert.match(view.textContent ?? '', /Could not check Mexerica Cloud/u)
      assert.ok(button(view, 'Try again'))
    },
  )
})
