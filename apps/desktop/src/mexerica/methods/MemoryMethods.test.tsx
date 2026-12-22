// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Method, MethodCommand, MethodResult } from './contract'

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
notifyManager.setScheduler(queueMicrotask)

const team = 'a'.repeat(24)
const method: Method = {
  source: 'personal',
  sourceRevision: 7,
  id: 'b'.repeat(64),
  revision: 'r1',
  text: 'Read the release log.\nCompare the build numbers.',
  confirmed: ['first', 'second'],
  eligible: ['old', 'boundary', 'duplicate', 'eligible'],
  rejectedAt: '2026-03-02T00:00:00Z',
  unavailable: false,
  approved: false,
}

function task(id: string, recordId: string, completedAt = '2026-03-03T00:00:00Z') {
  return { id, recordId, completedAt, title: 'Private task ' + recordId }
}

const calls: { teamId: string; cmd: MethodCommand }[] = []
let response: MethodResult
let conflict = false

Object.assign(dom, {
  api: {
    memoryMethods: async (teamId: string, cmd: MethodCommand) => {
      calls.push({ teamId, cmd })
      if (conflict && cmd.kind !== 'list') throw new Error('conflict')

      return response
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { MemoryMethods } = await import('./MemoryMethods')
const body = dom.document.body
const host = body.appendChild(dom.document.createElement('div'))
const client = new QueryClient()
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  conflict = false
  response = {
    paused: false,
    items: [method],
    tasks: [
      task('before', 'old', '2026-03-01T00:00:00Z'),
      task('at', 'boundary', method.rejectedAt),
      task('first', 'duplicate'),
      task('unverified', 'missing'),
      task('third', 'eligible'),
    ],
  }
  root = createRoot(host as unknown as HTMLElement)
})

afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  calls.length = 0
})

async function render(userId = 'owner', teamId = team) {
  const user = userId ? { id: userId, name: userId, username: userId, email: '' } : null

  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <CurrentUserContext value={user}>
          <MemoryMethods teamId={teamId} />
        </CurrentUserContext>
      </QueryClientProvider>,
    ),
  )
}

function button(label: string) {
  const target = [...body.querySelectorAll('button')].find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label,
  )

  assert.ok(target, 'Missing ' + label + ' in ' + body.textContent)

  return target
}

const click = (label: string) => act(async () => button(label).click())
const confirm = 'I verified this method worked'
const approve = 'Approve this revision'

async function choose() {
  const trigger = button('Completed private task')

  await act(async () => {
    trigger.dispatchEvent(new dom.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
  })
  const options = [...body.querySelectorAll('[role=option]')]

  assert.equal(options.length, 1)
  const [option] = options

  assert.ok(option instanceof dom.HTMLElement)
  assert.match(option.textContent, /Private task eligible/)
  await act(async () => option.click())
}

test('copy and confirm one eligible record, then approve only the returned revision', async () => {
  await render()
  assert.match(body.textContent, /Repeated workflow · Revision 7/)
  assert.match(body.textContent, /2 of 3 confirmations/)
  assert.match(body.textContent, /Only tasks completed after rejection count/)
  assert.ok(body.textContent.includes(method.text))
  assert.equal(button(confirm).disabled, true)
  assert.ok(!body.textContent.includes(approve))
  await click('Copy')
  assert.equal(await dom.navigator.clipboard.readText(), method.text)
  assert.ok(button('Copied'))
  await choose()
  assert.equal(button(confirm).disabled, false)
  assert.deepEqual(calls, [{ teamId: team, cmd: { kind: 'list' } }])

  const verified = { ...method, revision: 'r2', confirmed: [...method.confirmed, 'third'] }

  response = { ...response, items: [verified] }
  await click(confirm)
  assert.deepEqual(calls.slice(1), [
    {
      teamId: team,
      cmd: {
        kind: 'confirm',
        id: method.id,
        revision: 'r1',
        taskId: 'third',
        recordId: 'eligible',
        attested: true,
      },
    },
  ])
  assert.equal(button(approve).disabled, false)
  assert.doesNotMatch(body.textContent, /Create personal Skill/)
  response = { ...response, items: [{ ...verified, revision: 'r3', approved: true }] }
  await click(approve)
  assert.deepEqual(calls.slice(2), [
    { teamId: team, cmd: { kind: 'approve', id: method.id, revision: 'r2' } },
  ])
  assert.match(body.textContent, /Approved for private use/)
  assert.ok(button('Create personal Skill'))
})

test('refresh cannot confirm a previously selected record that lost eligibility', async () => {
  await render()
  await choose()
  response = { ...response, items: [{ ...method, eligible: ['missing'] }] }
  await click('Refresh')
  assert.equal(button(confirm).disabled, true)
  assert.doesNotMatch(body.textContent, /Private task eligible/)
  response = { ...response, items: [{ ...method, eligible: [] }] }
  await click('Refresh')
  assert.match(body.textContent, /No other completed private tasks/)
  assert.doesNotMatch(body.textContent, /I verified|Approve this revision|Create personal Skill/)
  assert.ok(calls.every(({ cmd }) => cmd.kind === 'list'))
})

test('an approval conflict reloads evidence without retrying or promoting a Skill', async () => {
  response = { ...response, items: [{ ...method, confirmed: ['first', 'second', 'third'] }] }
  await render()
  response = { ...response, items: [{ ...method, revision: 'r2' }] }
  conflict = true
  await click(approve)
  assert.deepEqual(
    calls.map(({ cmd }) => cmd.kind),
    ['list', 'approve', 'list'],
  )
  assert.match(body.textContent, /Check the latest revision/)
  assert.match(body.textContent, /2 of 3 confirmations/)
  assert.doesNotMatch(body.textContent, /Approve this revision|Create personal Skill/)
})

test('paused methods can withdraw an unavailable Skill without exposing its contents', async () => {
  response = {
    paused: true,
    tasks: [],
    items: [
      {
        ...method,
        source: 'playbook',
        text: '',
        eligible: [],
        confirmed: [],
        unavailable: true,
        skill: 'method-42',
      },
    ],
  }
  await render()
  assert.match(body.textContent, /Memory is paused/)
  assert.match(body.textContent, /Team Playbook · Revision 7/)
  assert.match(body.textContent, /Unavailable/)
  assert.doesNotMatch(
    body.textContent,
    /Read the release log|Copy|I verified|Approve this revision|Create personal Skill/,
  )
  response = { ...response, items: [] }
  await click('Withdraw method and Skill')
  assert.deepEqual(calls.slice(1), [
    { teamId: team, cmd: { kind: 'withdraw', id: method.id, revision: method.revision } },
  ])
  assert.doesNotMatch(body.textContent, /method-42/)
})

test('only a way of working kept from a chat can be removed, and only after a second click', async () => {
  await render()
  assert.doesNotMatch(body.textContent, /Suggested by a Bot/)
  assert.ok(![...body.querySelectorAll('button')].some((item) => item.textContent === 'Remove'))
  response = { ...response, items: [{ ...method, title: 'Release notes', origin: 'chat' }] }
  await click('Refresh')
  assert.match(body.textContent, /Release notes · Revision 7/)
  assert.match(body.textContent, /Suggested by a Bot/)
  await click('Remove')
  assert.match(body.textContent, /Remove this method\?/)
  assert.ok(calls.every(({ cmd }) => cmd.kind === 'list'))
  const confirmed = [...body.querySelectorAll('[role=alertdialog] button, [role=dialog] button')]
    .filter((item) => item.textContent === 'Remove')
    .at(-1)

  assert.ok(confirmed instanceof dom.HTMLElement)
  response = { ...response, items: [] }
  await act(async () => confirmed.click())
  assert.deepEqual(calls.at(-1), {
    teamId: team,
    cmd: { kind: 'remove', id: method.id, revision: method.revision },
  })
  assert.doesNotMatch(body.textContent, /Release notes/)
})

test('changing account or team discards text and record selection, signing out clears the panel', async () => {
  await render()
  await choose()
  response = { ...response, items: [{ ...method, text: 'Second person' }] }
  await render('second')
  assert.match(body.textContent, /Second person/)
  assert.doesNotMatch(body.textContent, /Read the release log/)
  assert.equal(button(confirm).disabled, true)
  await choose()
  const otherTeam = 'c'.repeat(24)

  response = { ...response, items: [{ ...method, text: 'Second team' }] }
  await render('second', otherTeam)
  assert.match(body.textContent, /Second team/)
  assert.doesNotMatch(body.textContent, /Second person/)
  assert.equal(button(confirm).disabled, true)
  await render('')
  assert.equal(host.textContent, '')
  assert.deepEqual(
    calls.map(({ teamId }) => teamId),
    [team, team, otherTeam],
  )
})
