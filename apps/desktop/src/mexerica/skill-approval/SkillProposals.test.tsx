import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SkillProposal } from './contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, 'Event', { configurable: true, value: dom.Event })
Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
Object.defineProperty(globalThis, 'Event', { configurable: true, value: dom.Event })

const opened: string[] = []

mock.module('../settings-link/openSettings', () => ({
  requestSettingsSection: (section: string) => opened.push(section),
}))

const proposal = (name: string, revision: string, proposed: string): SkillProposal => ({
  name,
  byBot: true,
  requestedBy: 'u1',
  requestedAt: '2026-12-31T12:00:00.000Z',
  revision,
  instructions: { current: 'Prepare the message.', proposed },
  changes: [{ key: `skills/${name}/SKILL.md`, change: 'changed' }],
})
let waiting: SkillProposal[] = []

Object.assign(dom, {
  api: {
    mexericaSkillProposals: async () => waiting,
    atlasListTeamMembers: async () => [{ id: 'u1', name: 'Ana' }],
  },
})

const { createRoot } = await import('react-dom/client')
const { SkillProposals } = await import('./SkillProposals')
const { askedSkillApproval } = await import('./asked')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))
const text = () => dom.document.body.textContent ?? ''
const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find((row) => row.textContent?.startsWith(label))
const click = async (label: string) => {
  const target = button(label)

  assert.ok(target, label)
  await act(async () => target.click())
  await settle()
}

test('compares the sentences, hides them when the version changes, and opens the queue', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const show = (responseRevision: string, sessionId = 'chat-1') =>
    act(async () =>
      root.render(
        createElement(SkillProposals, {
          visible: true,
          teamId: 'team',
          tab: { sessionId },
          responseRevision,
        }),
      ),
    )

  await show('1')
  await settle()
  assert.equal(text(), '')

  waiting = [proposal('late-orders', 'a', 'Send the message.')]
  await show('2')
  await settle()
  assert.match(text(), /Proposed changes to skills: 1/)
  assert.match(text(), /Changed by an Agent for Ana/)
  assert.doesNotMatch(text(), /Send the message/)

  await click('late-orders')
  assert.match(text(), /Prepare the message\./)
  assert.match(text(), /Send the message\./)

  waiting = [proposal('late-orders', 'b', 'Send it at once.')]
  await show('3')
  await settle()
  assert.match(text(), /This changed since you opened it/)
  assert.doesNotMatch(text(), /message\.|at once/)
  await click('Check again')
  assert.match(text(), /Send it at once\./)

  await click('Review in Skills')
  assert.deepEqual(opened, ['workspace.skills'])
  assert.deepEqual(askedSkillApproval(), { name: 'late-orders', revision: 'b' })

  waiting = []
  await show('4')
  await settle()
  assert.equal(text(), '')
  await act(async () => root.unmount())
})
