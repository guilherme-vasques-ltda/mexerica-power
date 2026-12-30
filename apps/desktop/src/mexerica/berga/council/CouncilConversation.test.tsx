import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  CouncilAction,
  CouncilDraft,
  CouncilRequest,
} from '../../../../shared/mexerica/council'
import type { BergaOperation, BergaResponse } from '../types'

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

const participants = [
  { botId: 'sales', name: 'Sales', summary: 'Sales context', model: 'Model A' },
  { botId: 'finance', name: 'Finance', summary: 'Pricing context', model: 'Model B' },
]
const budget = { maxCalls: 4, durationMs: 600_000, cost: 'unavailable' } as const
const question = 'Launch on Friday or on Monday?'
const operations: Record<string, CouncilAction[]> = {}
const stored = new Map<string, CouncilRequest>()
let supportsCouncil = true
let participantSnapshot = 'roster-version-1'

function council(userId: string, op: CouncilAction): BergaResponse {
  operations[userId] ??= []
  operations[userId].push(op)
  const draft: CouncilDraft | undefined =
    op.action === 'preview' || op.action === 'start' ? op.draft : undefined

  switch (op.action) {
    case 'journal':
      return {
        ok: true,
        value: {
          sequence: 0,
          version: 1,
          history: [],
          tasks: [],
          projects: [],
          minutes: 60,
          memoryAllowed: true,
        },
      }
    case 'changeJournal':
      return {
        ok: true,
        value: {
          sequence: 1,
          version: 1,
          history: [],
          tasks: [],
          projects: [],
          minutes: 60,
          memoryAllowed: true,
        },
      }
    case 'settings':
      return { ok: true, value: { enabled: true } }
    case 'list':
      return { ok: true, value: { requests: stored.has(userId) ? [stored.get(userId)] : [] } }
    case 'preview':
      return {
        ok: true,
        value: {
          draft,
          participants,
          selectedParticipantIds: participants.map(({ botId }) => botId),
          budget,
          canStart: true,
          previewToken: participantSnapshot,
        },
      }
    case 'start': {
      if (op.previewToken !== participantSnapshot)
        return {
          ok: false,
          message: 'Review the participants again.',
          status: 409,
          code: 'council_changed',
        }
      const item: CouncilRequest = {
        ...op.draft,
        version: 1,
        mode: 'standard',
        status: 'queued',
        id: 'request-1',
        participants,
        budget,
        reviewBudget: budget,
        callsUsed: 0,
        createdAt: '2026-01-01T10:00:00.000Z',
        statusSince: '2026-01-01T10:00:00.000Z',
        deadlineAt: '2026-01-01T10:10:00.000Z',
        opinions: {},
        missing: [],
        interruptionUnconfirmed: false,
        sharedModel: false,
      }

      if (!stored.has(userId)) stored.set(userId, item)

      return { ok: true, value: stored.get(userId) }
    }
    case 'pause': {
      const item = stored.get(userId)

      assert.equal(op.version, item?.version)
      if (item) item.status = 'paused'

      return { ok: true, value: item }
    }
    default:
      throw new Error(`Unexpected Council action ${op.action}`)
  }
}

Object.assign(dom, {
  api: {
    mexericaBerga: (_teamId: string, op: BergaOperation) => {
      if (op.kind === 'capabilities')
        return Promise.resolve({
          ok: true,
          value: { berga: 1, ...(supportsCouncil ? { council: 1 } : {}) },
        })
      assert.equal(op.kind, 'council')

      return Promise.resolve(council(op.userId, op.command))
    },
  },
})

const { queryClient } = await import('../../../lib/query/client')
const { CouncilConversation } = await import('./CouncilConversation')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
  })

beforeEach(() => {
  queryClient.clear()
  stored.clear()
  for (const user of Object.keys(operations)) delete operations[user]
  dom.document.body.innerHTML = ''
  supportsCouncil = true
  participantSnapshot = 'roster-version-1'
})

async function render() {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const switchTo = async (userId: string, sessionId: string) => {
    await act(async () =>
      root.render(createElement(CouncilConversation, { teamId: 'team', userId, sessionId })),
    )
    await settle()
  }

  await switchTo('owner', 'chat')

  return { host, switchTo, unmount: () => act(async () => root.unmount()) }
}

async function click(label: string) {
  const button = [...dom.document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === label,
  )

  assert.ok(button, label)
  await act(async () => button.click())
  await settle()
}

async function fill(label: string, value: string) {
  const field = [...dom.document.querySelectorAll('label')]
    .find((node) => node.textContent?.trim().startsWith(label))
    ?.querySelector('textarea')

  assert.ok(field, label)
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  await act(async () => {
    setter?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('explicit preview preserves material and identity without starting a round', async () => {
  const ui = await render()

  try {
    assert.deepEqual(operations.owner.map((op) => op.action).sort(), ['list', 'settings'])
    await click('Ask for advice')
    await fill('Question', question)
    await fill('Alternatives', 'Friday\nMonday')
    await fill('Facts', 'Opening hours differ.')
    await click('Preview')
    assert.match(
      dom.document.body.textContent ?? '',
      /Council reviews use the selected perspectives/,
    )
    assert.match(dom.document.body.textContent ?? '', /Sales.*Finance/)
    assert.equal(stored.size, 0)
    await click('Cancel')
    assert.equal(stored.size, 0)
    await click('Ask for advice')
    await fill('Facts', 'Only Friday has shipping.')
    await click('Preview')
    await click('Start Council')
    const attempts = operations.owner.filter(
      (op) => op.action === 'preview' || op.action === 'start',
    )

    assert.equal(attempts.length, 3)
    assert.equal(new Set(attempts.map((op) => op.draft.decisionId)).size, 1)
    assert.equal(stored.get('owner')?.question, question)
    assert.deepEqual(stored.get('owner')?.facts, ['Only Friday has shipping.'])
    assert.deepEqual(attempts[2].draft.participantIds, ['sales', 'finance'])
    await click('Pause')
    assert.match(ui.host.textContent ?? '', /Paused/)
    await ui.switchTo('owner', 'other')
    assert.equal(ui.host.querySelector('[data-council-card]'), null)
    await ui.switchTo('other-account', 'chat')
    assert.equal(ui.host.querySelector('[data-council-card]'), null)
    await ui.switchTo('owner', 'chat')
    assert.ok(ui.host.querySelector('[data-council-card="request-1"]'))
  } finally {
    await ui.unmount()
  }
})

test('a server without Council capability shows no actions and receives no Council request', async () => {
  supportsCouncil = false
  const ui = await render()

  try {
    assert.equal(ui.host.textContent, '')
    assert.deepEqual(operations, {})
  } finally {
    await ui.unmount()
  }
})

test('the owner can review a private choice without publishing or treating it as execution', async () => {
  stored.set('owner', {
    id: 'one',
    originSessionId: 'chat',
    decisionId: 'original',
    version: 1,
    mode: 'standard',
    status: 'completed',
    participants,
    question,
    options: ['Friday', 'Monday'],
    facts: [],
    constraints: [],
    budget,
    callsUsed: 4,
    reviewBudget: budget,
    createdAt: '2030-01-01T12:00:00Z',
    statusSince: '2030-01-01T12:00:00Z',
    deadlineAt: '2030-01-01T12:10:00Z',
    result: {
      recommendation: 'Friday',
      decisiveFact: 'Speed',
      objection: 'Quality',
      changeCondition: 'Demand',
    },
    opinions: {},
    missing: [],
    interruptionUnconfirmed: false,
    sharedModel: false,
  })
  const view = await render()

  try {
    await settle()
    await click('Decision · Only you')
    await settle()
    await click('Add decision')
    await fill('Decision', 'Monday')
    await fill('Expected result', 'Fewer returns')
    await click('Review')
    assert.match(dom.document.body.textContent ?? '', /What was done · —/)
    assert.ok(!operations.owner.some((op) => op.action === 'changeJournal'))
    await click('Back')
    await fill('Decision', 'Next Monday')
    await click('Review')
    await click('Confirm')
    const writes = operations.owner.filter((op) => op.action === 'changeJournal')

    assert.equal(writes.length, 1)
    assert.equal(writes[0].sequence, 0)
    assert.equal(writes[0].change.action, 'record')
    assert.equal(writes[0].change.choice.decision, 'Next Monday')
    assert.equal(writes[0].change.choice.execution, undefined)
    assert.ok(!JSON.stringify(writes).includes('Friday'))
  } finally {
    await view.unmount()
  }
}, 30000)

test('a changed participant snapshot requires a fresh preview and another confirmation', async () => {
  const ui = await render()

  try {
    await click('Ask for advice')
    await fill('Question', question)
    await fill('Alternatives', 'Friday\nMonday')
    await click('Preview')
    participantSnapshot = 'roster-version-2'
    await click('Start Council')
    assert.equal(stored.size, 0)
    assert.ok(
      ![...dom.document.querySelectorAll('button')].some(
        (button) => button.textContent?.trim() === 'Start Council',
      ),
    )
    await click('Preview')
    assert.equal(stored.size, 0)
    await click('Start Council')
    const starts = operations.owner.filter((op) => op.action === 'start')

    assert.deepEqual(
      starts.map((op) => op.previewToken),
      ['roster-version-1', 'roster-version-2'],
    )
    assert.equal(starts[0].draft.decisionId, starts[1].draft.decisionId)
    assert.equal(stored.get('owner')?.id, 'request-1')
  } finally {
    await ui.unmount()
  }
})
