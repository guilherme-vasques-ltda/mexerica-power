// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { TopBar } = await import('./TopBar')
const { BRAND_SYMBOL, brandLogo } = await import('../brandAssets')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof TopBar>[0]

async function render(props: Props) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(TopBar, props)))

  return {
    container,
    button: (name: string) =>
      [...container.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === name,
      ),
    logo: () => container.querySelector('img[alt="Mexerica"]'),
    unmount: () => act(() => root.unmount()),
  }
}

test('the top bar shows the team, the sidebar toggle, history and the logo', async () => {
  const calls: string[] = []
  const view = await render({
    teamSegment: { label: 'Example team' },
    collapsed: false,
    onToggleCollapse: () => calls.push('toggle'),
    canGoBack: true,
    canGoForward: false,
    onBack: () => calls.push('back'),
    onForward: () => calls.push('forward'),
    compactLogo: false,
  })

  try {
    assert.ok(view.container.textContent?.includes('Example team'))
    const toggle = view.button('Hide sidebar')

    assert.ok(toggle, 'the sidebar toggle keeps its name')
    await act(() => toggle.click())
    assert.ok(view.button('Back'))
    assert.ok(view.button('Forward'))
    assert.equal(view.logo()?.getAttribute('src'), brandLogo('dark'))
    assert.deepEqual(calls, ['toggle'])
  } finally {
    await view.unmount()
  }
})

test('a collapsed sidebar offers to show it again', async () => {
  const view = await render({
    teamSegment: { label: 'Example team' },
    collapsed: true,
    onToggleCollapse: () => {},
  })

  try {
    assert.ok(view.button('Show sidebar'))
  } finally {
    await view.unmount()
  }
})

test('the team switcher is above the draggable logo layer and opens the team list', async () => {
  const calls: string[] = []
  const view = await render({
    teamSegment: {
      label: 'My workspace',
      onExpand: () => calls.push('refresh'),
      options: [{ key: 't2', label: 'Example team', onPick: () => calls.push('switch') }],
    },
    onOpenSettings: () => calls.push('settings'),
  })

  try {
    const row = view.container.querySelector('.titlebar-drag')
    const switcher = view.container.querySelector('button[aria-haspopup="menu"]')

    assert.ok(row)
    assert.ok(switcher)
    assert.equal(row.firstElementChild, view.logo()?.parentElement)
    assert.ok(row.lastElementChild?.classList.contains('titlebar-no-drag'))
    assert.ok(row.lastElementChild?.contains(switcher))
    assert.equal(switcher.textContent?.trim(), 'My workspace')
    await act(async () => {
      switcher.click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    assert.deepEqual(calls, ['refresh'])
    const teams = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.trim() === 'Switch team',
    )

    assert.ok(teams)
    await act(async () => {
      teams.focus()
      teams.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    const team = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.trim() === 'Example team',
    )

    assert.ok(team)
    await act(() => team.click())
    assert.deepEqual(calls, ['refresh', 'switch'])
  } finally {
    await view.unmount()
  }
})

test('a narrow window shows only the fruit', async () => {
  const view = await render({ teamSegment: { label: 'Example team' }, compactLogo: true })

  try {
    assert.equal(view.logo()?.getAttribute('src'), BRAND_SYMBOL)
  } finally {
    await view.unmount()
  }
})

test('search moved to the list card and Stats to the rail: the bar has neither', async () => {
  const view = await render({ teamSegment: { label: 'Example team' } })

  try {
    assert.equal(view.button('Search'), undefined)
    assert.equal(view.button('Stats'), undefined)
  } finally {
    await view.unmount()
  }
})

test('without a team the bar still draws, with the logo and a way to create one', async () => {
  const calls: string[] = []
  const view = await render({ showCreateTeam: true, onCreateTeam: () => calls.push('create') })

  try {
    assert.ok(view.logo())
    const create = [...view.container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Create or join team',
    )

    assert.ok(create)
    await act(() => create.click())
    assert.deepEqual(calls, ['create'])
  } finally {
    await view.unmount()
  }

  const bare = await render({})

  try {
    assert.ok(bare.logo())
  } finally {
    await bare.unmount()
  }
})
