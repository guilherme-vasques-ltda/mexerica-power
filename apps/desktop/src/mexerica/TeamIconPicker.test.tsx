// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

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

const { TeamBarIcon, TeamIconPicker } = await import('./TeamIconPicker')
const { createRoot } = await import('react-dom/client')

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(node))

  return { container, unmount: () => act(() => root.unmount()) }
}

test('the picker offers the eight icons by name and hands over the one picked', async () => {
  const picked: string[] = []
  const view = await render(
    createElement(TeamIconPicker, {
      onPick: async (id) => {
        picked.push(id)
      },
    }),
  )

  try {
    const buttons = [...view.container.querySelectorAll('[role="group"] button')]

    assert.deepEqual(
      buttons.map((button) => button.getAttribute('aria-label')),
      ['Person', 'Team', 'Office', 'Work', 'Shop', 'Home', 'Study', 'Sport'],
    )
    await act(async () => {
      ;(buttons[2] as unknown as HTMLButtonElement).click()
      await Promise.resolve()
    })
    assert.deepEqual(picked, ['office'])
  } finally {
    await view.unmount()
  }
})

test('the top bar shows a stroke icon without an image and the image when there is one', async () => {
  const bare = await render(createElement(TeamBarIcon, { name: 'Example team' }))

  try {
    assert.ok(bare.container.querySelector('svg'))
    assert.ok(!bare.container.textContent?.includes('EX'), 'no initials')
  } finally {
    await bare.unmount()
  }

  const withImage = await render(
    createElement(TeamBarIcon, { name: 'Example team', src: 'https://example.com/team.png' }),
  )

  try {
    assert.equal(withImage.container.querySelector('svg'), null)
  } finally {
    await withImage.unmount()
  }
})

test('an image that fails to load falls back to the person icon, not to initials', async () => {
  const view = await render(
    createElement(TeamBarIcon, { name: 'Example team', src: 'https://example.com/broken.png' }),
  )

  try {
    const image = view.container.querySelector('img')

    assert.ok(image)
    await act(() => {
      image.dispatchEvent(new dom.Event('error') as unknown as Event)
    })
    assert.equal(view.container.querySelector('img'), null)
    assert.ok(view.container.querySelector('svg'))
    assert.ok(!view.container.textContent?.includes('EX'), 'no initials')
  } finally {
    await view.unmount()
  }
})

test('the picker is disabled while something else saves the team image', async () => {
  const view = await render(
    createElement(TeamIconPicker, { disabled: true, onPick: async () => undefined }),
  )

  try {
    const buttons = [...view.container.querySelectorAll('[role="group"] button')]

    assert.equal(buttons.length, 8)
    assert.ok(buttons.every((button) => button.hasAttribute('disabled')))
  } finally {
    await view.unmount()
  }
})
