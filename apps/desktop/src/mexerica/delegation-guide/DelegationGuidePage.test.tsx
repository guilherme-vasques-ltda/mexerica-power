import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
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

const { notifyManager } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

// A fictitious team: the server is a map in memory and nothing leaves this test.
const AT = '2026-12-20T00:00:00.000Z'
let admin = false
let saved: Record<string, string> = {}
const ops: unknown[] = []
const view = () => ({
  team: saved.team ? { text: saved.team, updatedAt: AT } : null,
  personal: saved.personal ? { text: saved.personal, updatedAt: AT } : null,
  canEditTeam: admin,
  maxLength: 2000,
})

Reflect.set(dom, 'api', {
  mexericaBerga: async (
    _team: string,
    op: { kind: string; scope?: string; text?: string | null },
  ) => {
    ops.push(op)
    if (op.kind === 'setDelegationGuide') {
      if (op.scope === 'team' && !admin)
        return {
          ok: false,
          status: 403,
          code: 'forbidden',
          message: 'Requires one of: ADMINISTRATOR',
        }
      if (op.text === null) delete saved[op.scope!]
      else saved[op.scope!] = op.text!
    }

    return { ok: true, value: view() }
  },
})
mock.module('../../views/settings/useAdminName', () => ({ useAdminName: () => 'Bia' }))

const { DelegationGuidePage } = await import('./DelegationGuidePage')
const { defaultGuide } = await import('./defaultGuide')
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

type Root = { querySelectorAll: (s: string) => Iterable<Element> }
const buttons = (root: Root, text: string) =>
  [...root.querySelectorAll('button')].filter((b) => b.textContent === text) as HTMLButtonElement[]
const click = async (element: Element | undefined) => {
  assert.ok(element)
  await act(async () => {
    element.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as unknown as Event)
    await settle()
  })
}
const type = async (area: HTMLTextAreaElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area), 'value')?.set

    setter?.call(area, value)
    area.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    await settle()
  })
}

async function render(asAdmin: boolean) {
  admin = asAdmin
  saved = {}
  ops.length = 0
  queryClient.clear()
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  let back = 0

  await act(async () => {
    root.render(
      createElement(DelegationGuidePage, {
        teamId: 'team',
        userId: 'ana',
        onBack: () => {
          back += 1
        },
      }),
    )
    await settle()
  })

  return {
    container,
    back: () => back,
    areas: () => [...container.querySelectorAll('textarea')] as unknown as HTMLTextAreaElement[],
    done: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('a member saves and restores their own guide, and only reads the team’s', async () => {
  const page = await render(false)

  try {
    const text = page.container.textContent

    assert.match(text, /Guide for choosing an AI/)
    assert.match(text, /never turns on a Bot or a model that is off/)
    assert.match(text, /Only Bia can change this\./)
    assert.doesNotMatch(text, /Mexerica Engine|runtime|harness|mcp__/iu)
    assert.equal(page.areas().length, 1, 'only the personal guide is editable')
    assert.equal(page.areas()[0]!.value, defaultGuide(), 'the default comes in the app language')
    assert.ok(page.container.textContent.includes(defaultGuide().split('\n')[0]!))
    assert.equal(buttons(page.container, 'Restore default')[0]!.disabled, true)

    await type(page.areas()[0]!, 'Research stays cheap.')
    await click(buttons(page.container, 'Save')[0])
    assert.deepEqual(ops.at(-1), {
      kind: 'setDelegationGuide',
      scope: 'personal',
      text: 'Research stays cheap.',
    })
    assert.equal(saved.personal, 'Research stays cheap.')
    assert.equal(page.areas()[0]!.value, 'Research stays cheap.')

    await click(buttons(page.container, 'Restore default')[0])
    assert.deepEqual(ops.at(-1), { kind: 'setDelegationGuide', scope: 'personal', text: null })
    assert.equal(saved.personal, undefined)
    assert.equal(page.areas()[0]!.value, defaultGuide())
    assert.equal(
      ops.some((op) => (op as { scope?: string }).scope === 'team'),
      false,
      'a member never writes the team guide',
    )

    await click(page.container.querySelector('nav button') ?? undefined)
    assert.equal(page.back(), 1, 'the crumbs lead back to AI for Bots')
  } finally {
    await page.done()
  }
})

test('an administrator edits and restores the team guide too, up to 2,000 characters', async () => {
  const page = await render(true)

  try {
    assert.equal(page.areas().length, 2)
    assert.doesNotMatch(page.container.textContent, /Only Bia can change this/)
    const team = page.areas()[1]!

    assert.equal(team.maxLength, 2000)
    await type(team, 'Reviews use the strongest model.')
    await click(buttons(page.container, 'Save')[1])
    assert.deepEqual(ops.at(-1), {
      kind: 'setDelegationGuide',
      scope: 'team',
      text: 'Reviews use the strongest model.',
    })
    assert.equal(saved.team, 'Reviews use the strongest model.')
    await click(buttons(page.container, 'Restore default')[1])
    assert.equal(saved.team, undefined)
    assert.equal(page.areas()[1]!.value, defaultGuide())
  } finally {
    await page.done()
  }
})
