import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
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

const card = (id: string, name: string, category: string) => ({
  id,
  version: '1.0.0',
  name,
  author: 'Mexerica',
  official: true,
  featured: false,
  category,
  avatar: '09-frida',
  role: '09-frida',
  summary: `${name} summary`,
  highlights: [],
  examples: [],
  integrations: [],
})
let templates: () => Promise<unknown>
let discover: string[] | null
let packs: boolean
let offline = false
let role: string

mock.module('../../components/channels/botTemplates', () => ({
  useBotTemplates: () =>
    useQuery({ queryKey: ['templates'], queryFn: () => templates(), retry: false }),
}))
mock.module('../../components/channels/BotTemplateDialog', () => ({
  BotTemplateDialog: (props: {
    template: { id: string }
    onClose: () => void
    onOpen: (id: string) => void
  }) =>
    createElement(
      'div',
      { role: 'dialog', 'data-template': props.template.id },
      createElement('button', { onClick: () => props.onOpen('chat-1') }, 'Add Bot'),
      createElement('button', { onClick: props.onClose }, 'Close'),
    ),
}))
mock.module('../../lib/query/team', () => ({
  teamMembersQuery: () => ({
    queryKey: ['members'],
    queryFn: () => Promise.resolve([{ id: 'u', role }]),
  }),
}))
Object.assign(dom, {
  api: {
    mexericaSkillsDiscoverCapabilities: () =>
      offline ? Promise.reject(new Error('offline')) : Promise.resolve(discover),
    mexericaSkillsDiscoverSearch: () => Promise.resolve([]),
    mexericaSkillPackCapabilities: () =>
      offline ? Promise.reject(new Error('offline')) : Promise.resolve(packs),
    mexericaSkillPacks: () => Promise.resolve([]),
  },
})

const { MarketplacePage } = await import('./MarketplacePage')
const { skillScopeFor } = await import('../skill-scope')
const { createRoot } = await import('react-dom/client')

async function render() {
  const container = dom.document.createElement('div')
  const opened: string[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const settle = () => act(() => new Promise((done) => setTimeout(done, 20)))

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(MarketplacePage, {
          teamId: 't',
          userId: 'u',
          onOpenConversation: (id: string) => opened.push(id),
          onManageSkills: () => opened.push('skills'),
        }),
      ),
    ),
  )
  await settle()
  const button = (name: string) =>
    [...dom.document.querySelectorAll('button')].find((item) => item.textContent?.includes(name))

  return {
    container,
    opened,
    settle,
    button,
    click: async (name: string) => {
      const target = button(name)

      assert.ok(target, name)
      await act(() => target.click())
      await settle()
    },
    text: () => container.textContent ?? '',
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const reset = () => {
  templates = () =>
    Promise.resolve([card('a', 'Ana Notes', 'Writing'), card('b', 'Beto Sales', 'Sales')])
  discover = ['popular']
  packs = true
  role = 'ADMINISTRATOR'
}

test('a ready-made Bot opens its details first and lands in its chat once added', async () => {
  reset()
  const view = await render()

  assert.match(view.text(), /Ready-made Agents.*Ana Notes.*Writing.*Beto Sales.*Sales/s)
  await view.click('Beto Sales')
  assert.ok(dom.document.querySelector('[data-template="b"]'))
  assert.deepEqual(view.opened, [])
  await view.click('Close')
  assert.equal(dom.document.querySelector('[role="dialog"]'), null)
  await view.click('Ana Notes')
  await view.click('Add Bot')
  assert.deepEqual(view.opened, ['chat-1'])
  await view.close()
})

test('a catalog that fails says so and can be read again', async () => {
  reset()
  const answer = templates

  templates = () => Promise.reject(new Error('offline'))
  const view = await render()

  assert.match(view.text(), /Could not load Agent templates/)
  templates = answer
  await view.click('Retry')
  assert.match(view.text(), /Ana Notes/)
  await view.close()
})

test('the skill catalogs open the dialogs the Skills page uses', async () => {
  reset()
  const view = await render()

  assert.match(view.text(), /Discover skills.*Skill packs/s)
  await view.click('Open')
  assert.match(dom.document.body.textContent ?? '', /No skills match your search/)
  await view.click('Done')
  await view.click('Manage skills')
  assert.deepEqual(view.opened, ['skills'])
  assert.equal(skillScopeFor(''), 'personal')
  await view.settle()
  assert.equal(skillScopeFor(''), 'team')
  await view.close()
})

test('a member who cannot change team skills can only discover for themselves', async () => {
  reset()
  role = 'VIEWER'
  const view = await render()

  assert.equal(view.button('Open')?.hasAttribute('disabled'), false)
  assert.doesNotMatch(view.text(), /Only administrators and editors/)
  await view.click('Team')
  assert.equal(view.button('Open')?.hasAttribute('disabled'), true)
  assert.match(view.text(), /Only administrators and editors can add skills to the team/)
  await view.close()
})

test('a server with no skill catalog says so, and nothing about groups of Bots is offered', async () => {
  reset()
  discover = null
  packs = false
  const view = await render()

  assert.match(view.text(), /This server does not offer skills to discover yet/)
  assert.equal(view.button('Open'), undefined)
  assert.doesNotMatch(view.text(), /group/i)
  await view.close()
})

test('a lost connection is not told as a server without skills, and can be tried again', async () => {
  reset()
  offline = true
  const view = await render()

  assert.match(view.text(), /Could not load skills\./)
  assert.doesNotMatch(view.text(), /does not offer skills/)
  offline = false
  await view.click('Retry')
  assert.match(view.text(), /Discover skills/)
  await view.close()
})
