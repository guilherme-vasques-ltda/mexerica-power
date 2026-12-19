// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ImproveDraftOp, ImproveDraftView, ImproveScope } from './contract'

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

class AtlasHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super('Test response')
  }
}

const writes: ImproveDraftOp[] = []
let listAnswer: ImproveDraftView[] | null = []
let createAnswer: ImproveDraftView | null = null
let decideAnswer: ImproveDraftView | null = null
const viewer = 'viewer'

const sampleDraft = (overrides: Partial<ImproveDraftView> = {}): ImproveDraftView => ({
  id: '11111111-2222-4333-8444-555555555555',
  sourceSessionId: 'task-1',
  revision: 1,
  track: 'workflow',
  target: 'skill',
  status: 'pending',
  title: 'Verify totals before replying',
  rationale: 'Avoid arithmetic mistakes.',
  evidence: 'Turn 3 miscalculated the subtotal.',
  currentText: 'Draft reply.',
  proposedText: 'Check totals.\nDraft reply.',
  diff: {
    lines: [
      { kind: 'add', text: 'Check totals.' },
      { kind: 'context', text: 'Draft reply.' },
    ],
    truncated: false,
  },
  stats: {
    beforeChars: 12,
    afterChars: 26,
    charDelta: 14,
    addedLines: 1,
    removedLines: 0,
    bloatWarning: false,
  },
  bloatWarning: false,
  recommendSkill: false,
  securityStatus: 'pass',
  securityReason: null,
  advisories: [],
  contentDigest: 'a'.repeat(64),
  createdAt: '2026-12-19T18:00:00.000Z',
  decidedAt: null,
  ...overrides,
})

mock.module('../../../electron/agent/http.ts', () => ({
  AtlasHttpError,
  agentAccount: async () => ({ userId: viewer }),
  callJson: async (_method: string, route: string, body?: unknown) => {
    if (route.includes('?sourceSessionId=')) {
      if (listAnswer === null) throw new AtlasHttpError(404)

      return { version: 1, drafts: listAnswer }
    }
    if (route.endsWith('/decide')) {
      return { version: 1, draft: decideAnswer }
    }
    if (body) return { version: 1, draft: createAnswer }

    return null
  },
}))

const sender = { mainFrame: { url: 'app://./index.html' }, getType: () => 'window' }

mock.module('electron', () => ({
  BrowserWindow: { fromWebContents: (contents: unknown) => contents === sender },
}))

const { improveDraftChannels } = await import('../../../electron/mexerica/improve-draft')
const invoke = improveDraftChannels['agent:mexericaImproveDraft']
const event = { sender, senderFrame: sender.mainFrame } as unknown as Parameters<typeof invoke>[0]

Object.assign(dom, {
  api: {
    mexericaImproveDraft: (scope: ImproveScope, op: ImproveDraftOp) => {
      if (op.kind !== 'list') writes.push(op)

      return invoke(event, scope, op)
    },
  },
})
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: viewer }) }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ImproveDraftAction } = await import('./ImproveDraftAction')

const body = dom.document.body
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

async function show(drafts: ImproveDraftView[] | null) {
  listAnswer = drafts
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ImproveDraftAction teamId="team" sessionId="task-1" />))
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  writes.length = 0
  listAnswer = []
  createAnswer = null
  decideAnswer = null
})

function button(label: string) {
  return [...body.querySelectorAll('button')].find((item) => item.textContent?.includes(label))
}

async function click(label: string) {
  await act(async () => {
    const found = button(label)

    assert.ok(found, `Missing button "${label}"`)
    found.click()
  })
}

async function typeField(name: string, value: string) {
  const field = body.querySelector(`[name="${name}"]`)
  const proto =
    field instanceof dom.HTMLTextAreaElement ? dom.HTMLTextAreaElement : dom.HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set

  assert.ok(field && setter, `Missing field "${name}"`)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('hides the button when the server does not support improvement drafts', async () => {
  await show(null)
  assert.equal(button('Improve Bot or Skill'), undefined)
})

test('creates a skill draft for review and requires explicit manual approval', async () => {
  const pending = sampleDraft()
  const approved = sampleDraft({
    status: 'approved',
    revision: 2,
    decidedAt: '2026-12-19T18:05:00.000Z',
  })

  createAnswer = pending
  decideAnswer = approved
  await show([])
  await click('Improve Bot or Skill')

  assert.equal(button('Create draft for review')?.disabled, true)
  await typeField('title', pending.title)
  await typeField('rationale', pending.rationale)
  await typeField('evidence', pending.evidence)
  await typeField('currentText', pending.currentText)
  await typeField('proposedText', pending.proposedText)
  await click('Create draft for review')

  assert.equal(writes.length, 1)
  assert.equal(writes[0]?.kind, 'create')
  assert.match(body.textContent, /Security: Pass/u)
  assert.match(body.textContent, /\+14 chars/u)
  assert.equal(button('Approve draft')?.disabled, false)

  await click('Approve draft')
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[1], {
    kind: 'decide',
    id: pending.id,
    decision: 'approve',
    revision: 1,
    contentDigest: pending.contentDigest,
  })
  assert.match(body.textContent, /Approved/u)
  assert.equal(button('Approve draft'), undefined)

  let copiedText = ''

  Object.defineProperty(dom.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        copiedText = text
      },
    },
  })
  await click('Copy proposed text')
  assert.equal(copiedText, approved.proposedText)
  assert.ok(button('Copied'))
})

test('shows full proposed text when diff preview is truncated', async () => {
  const truncated = sampleDraft({
    proposedText: 'Hidden tail line that must remain visible for review.',
    diff: {
      lines: [{ kind: 'add', text: 'First line only' }],
      truncated: true,
    },
  })

  await show([truncated])
  await click('Improve Bot or Skill')
  await click(truncated.title)

  assert.match(body.textContent, /Full proposed text \(diff preview was truncated\)/u)
  assert.match(body.textContent, /Hidden tail line that must remain visible for review\./u)
})

test('shows bloat warning and disables approval when security blocks a draft', async () => {
  const blocked = sampleDraft({
    target: 'bot_instructions',
    bloatWarning: true,
    recommendSkill: true,
    stats: {
      beforeChars: 20,
      afterChars: 520,
      charDelta: 500,
      addedLines: 10,
      removedLines: 0,
      bloatWarning: true,
    },
    securityStatus: 'blocked',
    securityReason: 'secret',
  })

  await show([blocked])
  await click('Improve Bot or Skill')
  await click(blocked.title)

  assert.match(body.textContent, /Consider an on-demand skill instead/u)
  assert.match(body.textContent, /Security: Blocked/u)
  assert.equal(button('Approve draft')?.disabled, true)
  assert.equal(button('Reject')?.disabled, false)
})
