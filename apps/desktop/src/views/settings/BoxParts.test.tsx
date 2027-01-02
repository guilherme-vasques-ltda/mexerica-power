import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { AgentDevice } from '../../api'
import type { RuntimeInstance } from '../../types/runtime'
import type { ReactNode } from 'react'

mock.module('../../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children }: { children: ReactNode }) => createElement('button', null, children),
  MenuContent: ({ children }: { children: ReactNode }) => createElement('ul', null, children),
  MenuItem: ({ children, disabled }: { children: ReactNode; disabled?: boolean }) =>
    createElement('li', { 'aria-disabled': disabled ? 'true' : undefined }, children),
}))

const { NewAgentMenu } = await import('./BoxParts')

const agent = (provider: RuntimeInstance['provider'], signedIn: boolean) =>
  ({ id: provider, provider, local: { signedIn } }) as RuntimeInstance

function items(agents: RuntimeInstance[], here = false, platform = 'linux') {
  const html = renderToStaticMarkup(
    createElement(NewAgentMenu, {
      device: { label: 'Studio', platform } as AgentDevice,
      agents,
      busy: false,
      here,
      onAdd: () => {},
    }),
  )

  return [...html.matchAll(/<li( aria-disabled="true")?>(.*?)<\/li>/g)].map(
    ([, disabled, row]) => ({
      // Text only: every other piece of a row split on tag brackets is markup.
      text: row!
        .split(/[<>]/)
        .filter((_, index) => index % 2 === 0)
        .join(''),
      disabled: Boolean(disabled),
    }),
  )
}

test('a computer without Antigravity offers to install it', () => {
  const rows = items([agent('codex', true)])

  assert.ok(rows.some((row) => row.text === 'Codex'))
  assert.equal(
    rows.find((row) => row.text.includes('Antigravity'))?.text,
    'Antigravity',
    'A computer without Antigravity cannot add it',
  )
  assert.equal(rows.filter((row) => row.disabled).length, 0)
})

test('a signed-in Antigravity can still be added again, for another account', () => {
  const rows = items([agent('antigravity', true)])

  assert.deepEqual(
    rows.find((row) => row.text.includes('Antigravity')),
    { text: 'Antigravity', disabled: false },
  )
})

test('a signed-out Antigravity is offered to sign in', () => {
  const rows = items([agent('antigravity', false)])

  assert.deepEqual(
    rows.find((row) => row.text.includes('Antigravity')),
    { text: 'Sign in to Antigravity', disabled: false },
  )
})

test('the custom ACP item is offered on this computer only', () => {
  assert.ok(items([], true).some((row) => row.text === 'Custom ACP'))
  assert.ok(!items([], false).some((row) => row.text === 'Custom ACP'))
})

const MACOS_AND_LINUX_ONLY = ['Cursor', 'CodeBuddy', 'MiniMax Code', 'Custom ACP']
const offered = (platform: string) => items([], true, platform).map((row) => row.text)

test('a Windows computer offers only the AIs that run there', () => {
  const rows = offered('win32')

  assert.ok(rows.includes('Codex'))
  for (const name of MACOS_AND_LINUX_ONLY)
    assert.ok(!rows.some((row) => row.startsWith(name)), name)
})

test('a Mac still offers them all', () => {
  const rows = offered('darwin')

  for (const name of MACOS_AND_LINUX_ONLY)
    assert.ok(
      rows.some((row) => row.startsWith(name)),
      name,
    )
})
