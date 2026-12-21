import assert from 'node:assert/strict'

import { mock, setSystemTime, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentDevice } from '../../api'
import type { ReactNode } from 'react'

mock.module('../../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children, ...props }: { children: ReactNode }) =>
    createElement('button', { type: 'button', ...props }, children),
  MenuContent: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) =>
    createElement('div', { role: 'menuitem', onClick }, children),
  MenuSeparator: () => null,
}))
mock.module('../../views/settings/BoxAccessDialog', () => ({ BoxAccessDialog: () => null }))
mock.module('../../views/settings/useComputerSettings', () => ({
  useComputerSettings: () => ({ menuItem: null, dialog: null }),
}))
mock.module('../../views/settings/useComputerOwner', () => ({ useComputerOwner: () => null }))
mock.module('../../views/settings/useComputerUpdate', () => ({
  useComputerUpdate: () => ({ label: null, version: undefined, update: () => {} }),
}))
mock.module('../../views/settings/ComputerNotices', () => ({ ComputerNotices: () => null }))

const { BoxRow } = await import('../../views/settings/BoxRow')
const { boxRestarts } = await import('../../views/settings/boxRestartStore')

// A paused Box whose host has not joined yet: the list still reads it as away.
const box = {
  userId: 'owner',
  deviceId: 'box-wake',
  label: 'Build box',
  platform: 'linux',
  online: false,
  access: 'manage',
  box: { provider: 'instabox', sandboxId: 'sb', state: 'paused' },
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
} as unknown as AgentDevice

const resumes: string[] = []
// What the backend answers a resume; a test may hold it, as a slow provider or a held lease does.
let resumeAnswer: () => Promise<unknown> = () => Promise.resolve({ box: {} })

async function mount() {
  const dom = new Window()

  Object.assign(dom, {
    api: new Proxy(
      {},
      {
        get: (_target, name) => (deviceId: string) => {
          if (name === 'boxResume') {
            resumes.push(deviceId)

            return resumeAnswer()
          }

          return new Promise(() => {})
        },
      },
    ),
  })
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(BoxRow, {
        thisComputer: false,
        boxAvailable: true,
        teamId: 'team',
        device: box,
        agents: [],
        onSelect: () => {},
        onChanged: () => {},
      }),
    ),
  )

  return { container, unmount: () => act(() => root.unmount()) }
}

const status = (container: HTMLElement) =>
  container.querySelector('[role="status"]')?.textContent ?? ''
const tryAgain = (container: HTMLElement) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Try again')
// A list without the Box ends every restart this window follows for the team.
const forgetRestarts = () => boxRestarts.settle([], 'team')
const resumeButton = (container: HTMLElement) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Resume')
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 1_100)))

test('the card moves from resuming to slow at 15 s and to Try again at 2 min, never offline', async () => {
  const start = Date.parse('2026-12-21T10:00:00Z')

  setSystemTime(start)
  boxRestarts.start(box.deviceId, 'team', 'resume', undefined, start)
  const { container, unmount } = await mount()

  try {
    assert.equal(status(container), 'Resuming…')
    assert.equal(tryAgain(container), undefined)

    setSystemTime(start + 15_000)
    await tick()
    assert.equal(status(container), 'Taking longer than usual…')
    assert.equal(tryAgain(container), undefined)

    setSystemTime(start + 120_000)
    await tick()
    assert.equal(status(container), 'Could not wake it up')
    assert.doesNotMatch(container.textContent ?? '', /offline/i)

    // Try again asks to resume once more and starts the steps over.
    const button = tryAgain(container)

    assert.ok(button)
    await act(async () => button.click())
    await act(() => Promise.resolve())
    assert.deepEqual(resumes, [box.deviceId])
    assert.equal(status(container), 'Resuming…')
    assert.equal(tryAgain(container), undefined)
  } finally {
    await unmount()
    setSystemTime()
  }
})

test('the steps count from the click, also while the backend has not answered the resume yet', async () => {
  const start = Date.parse('2026-12-21T11:00:00Z')
  let answer: (value: unknown) => void = () => {}

  forgetRestarts()
  resumes.length = 0
  resumeAnswer = () =>
    new Promise((resolve) => {
      answer = resolve
    })
  setSystemTime(start)
  const { container, unmount } = await mount()

  try {
    const button = resumeButton(container)

    assert.ok(button)
    await act(async () => button.click())
    assert.deepEqual(resumes, [box.deviceId])
    assert.equal(status(container), 'Resuming…')

    setSystemTime(start + 15_000)
    await tick()
    assert.equal(status(container), 'Taking longer than usual…')

    setSystemTime(start + 120_000)
    await tick()
    assert.equal(status(container), 'Could not wake it up')

    // The answer arriving late does not start the steps over.
    await act(async () => answer({ box: {} }))
    assert.equal(status(container), 'Could not wake it up')
  } finally {
    await unmount()
    resumeAnswer = () => Promise.resolve({ box: {} })
    setSystemTime()
  }
})

test('a resume the backend refuses leaves no steps behind', async () => {
  const start = Date.parse('2026-12-21T12:00:00Z')

  forgetRestarts()
  resumes.length = 0
  resumeAnswer = () => Promise.reject(new Error('refused'))
  setSystemTime(start)
  const { container, unmount } = await mount()

  try {
    const button = resumeButton(container)

    assert.ok(button)
    await act(async () => button.click())
    await act(() => Promise.resolve())
    assert.deepEqual(resumes, [box.deviceId])
    assert.equal(boxRestarts.current().get(box.deviceId), undefined)
    assert.ok(resumeButton(container))
  } finally {
    await unmount()
    resumeAnswer = () => Promise.resolve({ box: {} })
    setSystemTime()
  }
})
