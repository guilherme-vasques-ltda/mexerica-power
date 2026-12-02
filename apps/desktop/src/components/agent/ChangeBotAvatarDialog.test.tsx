// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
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

const saved: [string, string, string | undefined][] = []

mock.module('../../api', () => ({
  api: {
    agentSetConversationAvatar: (botId: string, avatar: string, _team: string, bg?: string) => {
      saved.push([botId, avatar, bg])

      return Promise.resolve({})
    },
    agentUploadConversationAvatar: () => Promise.resolve({ avatar: '' }),
  },
}))
mock.module('../Modal', () => ({
  Modal: ({ children, title }: { children: ReactNode; title: string }) =>
    createElement('div', { 'data-modal': title }, children),
}))
mock.module('../../views/settings/AvatarPicker', () => ({
  AvatarPicker: ({ src }: { src?: string }) => createElement('img', { 'data-preview': src }),
}))
mock.module('../ui/toast', () => ({ toast: { apiError: () => {} } }))

const { receiveAgentAvatars } = await import('../../lib/agentAvatarChoices')
const { ChangeBotAvatarDialog } = await import('./ChangeBotAvatarDialog')
const { mexeriquinhaArt } = await import('../../mexerica/mexeriquinhas')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  saved.length = 0
})

async function open(botId: string, avatar: string | undefined, avatarBackground?: string) {
  receiveAgentAvatars([{ sessionId: botId, avatar, avatarBackground }], Date.now())
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(ChangeBotAvatarDialog, { request: { teamId: 'team', botId, title: 'Ana' } }),
    ),
  )
  const click = (element: Element | null | undefined) =>
    act(async () => {
      ;(element as unknown as HTMLElement).click()
      await Promise.resolve()
    })
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((one) => one.textContent?.includes(text))
  const submit = () =>
    act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })

  return {
    container,
    click,
    button,
    submit,
    pressed: () => [...container.querySelectorAll('[aria-pressed="true"]')],
    preview: () => container.querySelector('[data-preview]')?.getAttribute('data-preview') ?? '',
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('a picked role is pressed, and picking another saves its id', async () => {
  const view = await open('bot-role', 'codaba')

  try {
    assert.equal(view.pressed().length, 1)
    assert.match(view.pressed()[0]?.textContent ?? '', /Codaba/)
    assert.match(view.preview(), /\/developer\//)
    await view.click(view.button('Gentileza'))
    await view.submit()
    assert.deepEqual(saved, [['bot-role', 'gentileza', 'none']])
  } finally {
    await view.close()
  }
})

test('a legacy character presses no role, shows the default face, and keeps its name on a tint', async () => {
  const view = await open('bot-legacy', '07-ada')

  try {
    assert.equal(view.pressed().length, 0)
    assert.match(view.container.textContent ?? '', /No role picked yet/)
    assert.match(view.preview(), new RegExp(`/${mexeriquinhaArt('bot-legacy')}/`))
    // Save with nothing changed changes nothing.
    await view.submit()
    assert.deepEqual(saved, [])
  } finally {
    await view.close()
  }
  const again = await open('bot-legacy-2', '07-ada')

  try {
    await again.click(again.container.querySelector('[role="radio"][aria-label="Sky"]'))
    await again.submit()
    assert.deepEqual(saved, [['bot-legacy-2', '07-ada', 'sky']])
  } finally {
    await again.close()
  }
})

test('No role is pressed only when base is stored', async () => {
  const view = await open('bot-base', 'base')

  try {
    assert.equal(view.pressed().length, 1)
    assert.match(view.pressed()[0]?.textContent ?? '', /No role/)
    assert.match(view.preview(), /\/base\//)
  } finally {
    await view.close()
  }
})
