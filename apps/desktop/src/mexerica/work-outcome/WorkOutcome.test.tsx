import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { UndoTurn } from '../../../shared/mexerica/turn-undo-screen'
import type { Message, Tab } from '../../components/agent/panel/model'
import type { ToolPart } from '../../components/agent/panel/parts'
import type { FileTransferGroup } from '../../types'
import type { RunProof } from '../run-proof/proof'
import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'http://localhost' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}
for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let changed: UndoTurn[] = []

mock.module('../chat/checkpoints/useReplyTurns', () => ({ useReplyTurns: () => changed }))

const { ReplyFooter } = await import('../../components/agent/panel/replyFooter')
const { setActivityDetailLevel } = await import('../activity-detail/preference')

const proof: RunProof = {
  read: { files: 0, pages: 0, searches: 0 },
  done: { files: 0, messages: 0, commands: 0, other: 0 },
  asked: 0,
  failed: 0,
  unconfirmed: 0,
  refused: 0,
  items: [],
}
const tool = (toolCallId: string, toolName = 'local_exec'): ToolPart => ({
  type: 'tool',
  toolCallId,
  toolName,
  state: 'output-available',
})
const answer = (parts: Message['parts']): Message => ({ id: 'a1', role: 'assistant', parts })
const twoCalls = [tool('write'), tool('check')]
const result = (data: Partial<RunProof> = {}): Message['parts'][number] => ({
  type: 'data-mexerica-proof',
  data: { ...proof, ...data },
})
const saved = result({
  done: { ...proof.done, files: 1 },
  items: [{ kind: 'file', state: 'done', name: 'quote.md' }],
})
const plan = (status: 'pending' | 'completed' = 'pending'): ToolPart => ({
  ...tool('acp-plan-1', 'updatePlan'),
  input: {
    plan: [
      { text: 'Prepare quote', status: 'completed' },
      { text: 'Send quote', status },
    ],
  },
})

let root: Root | null = null
let host: ReturnType<typeof dom.document.createElement>

async function render(
  message: Message,
  opts: {
    live?: boolean
    outcome?: boolean
    all?: Message[]
    downloads?: FileTransferGroup[]
    runtimeState?: Tab['runtimeState']
  } = {},
) {
  if (!root) {
    host = dom.document.createElement('div')
    dom.document.body.appendChild(host)
    root = createRoot(host as unknown as HTMLElement)
  }
  const all = opts.all ?? [message]
  const tab = {
    sessionId: 's',
    title: 'Quote',
    messages: all,
    runtimeState: opts.runtimeState,
  } as Tab

  await act(async () =>
    root?.render(
      <ReplyFooter
        tab={tab}
        message={message}
        all={all}
        live={opts.live ?? false}
        outcome={opts.outcome ?? true}
        downloadGroups={opts.downloads}
        teamId="team"
      />,
    ),
  )

  return host
}

afterEach(async () => {
  await act(async () => {
    setActivityDetailLevel('everything')
    root?.unmount()
  })
  root = null
  changed = []
  dom.document.body.innerHTML = ''
})

test('plain answers and one isolated read keep the existing footer', async () => {
  const plain = await render(answer([{ type: 'text', text: 'Yes.' }]))

  assert.equal(plain.querySelector('[data-work-outcome]'), null)
  const read = await render(
    answer([tool('one', 'read'), result({ read: { ...proof.read, files: 1 } })]),
  )

  assert.equal(read.querySelector('[data-work-outcome]'), null)
  assert.match(read.textContent ?? '', /Files read: 1/)
})

test('the same footer moves from live progress to a partial result without repeating recorded work', async () => {
  const live = await render(answer([...twoCalls, plan()]), { live: true })
  const card = live.querySelector('[data-work-outcome]')
  const toggle = [...live.querySelectorAll('button')].find(
    (button) => button.textContent === 'How it was done',
  )

  assert.ok(toggle)
  assert.match(live.textContent ?? '', /Working…/)
  await act(() => toggle.click())
  assert.match(live.textContent ?? '', /Send quote/)
  const finished = await render(answer([...twoCalls, plan(), saved]))

  assert.equal(finished.querySelector('[data-work-outcome]'), card)
  assert.equal(finished.querySelector('[aria-expanded=true]'), toggle)
  assert.match(finished.textContent ?? '', /Partial result/)
  assert.match(finished.textContent ?? '', /1 of 2 steps done/)
  assert.match(finished.textContent ?? '', /quote\.md/)
  assert.equal(finished.textContent?.match(/Files saved: 1/g)?.length, 1)
  assert.equal(finished.querySelector('[data-proof-line]'), null)
  assert.equal(finished.querySelector('a'), null)
})

test('Zen retains failures, refusals and uncertainty after reloading the settled turn', async () => {
  setActivityDetailLevel('zen')
  const settled = await render(
    answer([
      ...twoCalls,
      plan('completed'),
      result({
        failed: 1,
        refused: 1,
        unconfirmed: 1,
        read: { ...proof.read, pages: 2 },
      }),
    ]),
  )

  assert.match(settled.textContent ?? '', /Result not recorded/)
  assert.match(settled.textContent ?? '', /Failures: 1/)
  assert.match(settled.textContent ?? '', /Not allowed: 1/)
  assert.match(settled.textContent ?? '', /Not confirmed: 1/)
  assert.doesNotMatch(settled.textContent ?? '', /Pages read/)
})

test('a handoff or a completed checklist alone does not claim a result', async () => {
  const delegated = await render(
    answer([
      tool('hand-off', 'berga_delegate'),
      result({
        done: { ...proof.done, other: 1 },
        items: [{ state: 'done', kind: 'helper' }],
      }),
    ]),
  )

  assert.match(delegated.textContent ?? '', /Delegation requested/)
  assert.doesNotMatch(delegated.textContent ?? '', /Partial result/)
})

test('a background operation stays in the footer when its runtime entry disappears', async () => {
  const turn = answer([tool('background')])
  const before = await render(turn, {
    live: true,
    runtimeState: {
      state: 'active',
      asyncTasks: { job: { id: 'job', state: 'running', toolCallId: 'background' } },
    },
  })
  const card = before.querySelector('[data-work-outcome]')

  assert.ok(card)
  const afterward = await render(turn)
  assert.equal(afterward.querySelector('[data-work-outcome]'), card)
  assert.match(afterward.textContent ?? '', /Result not recorded/)
})

test('preserves Undo, keeps a receipt file out of the duplicate row, and the switch restores the old footer', async () => {
  changed = [{ checkpointId: 'check', created: 1, modified: 0, deleted: 0 }] as UndoTurn[]
  const message = answer([...twoCalls, saved])
  const shown = await render(message)

  assert.match(shown.textContent ?? '', /Undo/)
  assert.doesNotMatch(shown.textContent ?? '', /Files saved:/)
  const disabled = await render(message, { outcome: false })

  assert.match(disabled.textContent ?? '', /Undo/)
  assert.equal(disabled.querySelector('[data-work-outcome]'), null)
})

test('an expired download stays unavailable and is never promoted to a confirmed result', async () => {
  const expired: FileTransferGroup = {
    groupId: 'g',
    direction: 'download',
    status: 'expired',
    label: null,
    createdAt: new Date(0).toISOString(),
    expiresAt: new Date(0).toISOString(),
    files: [
      {
        id: 'f',
        fileName: 'quote.pdf',
        status: 'ready',
        relPath: 'quote.pdf',
        size: 10,
        contentType: 'application/pdf',
      },
    ],
  }
  const shown = await render(answer(twoCalls), { downloads: [expired] })

  assert.match(shown.textContent ?? '', /Result not recorded/)
  assert.match(shown.textContent ?? '', /files are no longer available/)
  assert.equal(shown.querySelector('a'), null)
  assert.equal(shown.querySelector('button'), null)
})

test('an available file beside a failed transfer remains a partial result', async () => {
  const partial: FileTransferGroup = {
    groupId: 'partial',
    direction: 'download',
    status: 'partial',
    label: null,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    files: [
      {
        id: 'ready',
        fileName: 'quote.pdf',
        status: 'ready',
        relPath: 'quote.pdf',
        size: 10,
        contentType: 'application/pdf',
      },
      {
        id: 'failed',
        fileName: 'terms.pdf',
        status: 'failed',
        relPath: 'terms.pdf',
        size: 0,
        contentType: 'application/pdf',
      },
    ],
  }
  const shown = await render(answer(twoCalls), { downloads: [partial] })

  assert.match(shown.textContent ?? '', /Partial result/)
  assert.match(shown.textContent ?? '', /quote\.pdf/)
  assert.match(shown.textContent ?? '', /terms\.pdf/)
  assert.equal(shown.textContent?.match(/quote\.pdf/g)?.length, 1)
})

test('a finished checklist with recorded output shows the outcome without a second receipt', async () => {
  const shown = await render(answer([...twoCalls, plan('completed'), saved]))

  assert.match(shown.textContent ?? '', /Outcome/)
  assert.match(shown.textContent ?? '', /2 steps done/)
  assert.doesNotMatch(shown.textContent ?? '', /Partial result/)
  assert.equal(shown.querySelector('[data-proof-line]'), null)
})
