// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { STEP_RESULT_IPC } from '../../../shared/mexerica/skyberga-result.ts'
import { LOCALES, englishText } from '../../i18n/languages.ts'

import type { StepResult } from '../../../shared/mexerica/skyberga-result.ts'
import type { Message, Tab } from '../../components/agent/panel/model'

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
Object.defineProperty(dom, 'api', {
  configurable: true,
  value: new Proxy({}, { get: () => () => Promise.resolve({ groups: [] }) }),
})

const { createRoot } = await import('react-dom/client')
const { createSkybergaPreloadApi } = await import('../../../electron/preload-parts/skyberga.ts')
const { ConversationMessageList } =
  await import('../../components/agent/panel/conversationMessageList')
const { RESULT_ACTION_LOCALES, RESULT_ACTION_PT_BR } = await import('./copy.result-action.ts')
const { RESULT_LOCALES, RESULT_PT_BR } = await import('./copy.result.ts')
const { sky } = await import('./copy.ts')
const roots: ReturnType<typeof createRoot>[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await act(() => root.unmount())
  document.body.innerHTML = ''
  Reflect.deleteProperty(dom, 'mexericaSkyberga')
})

const messages: Message[] = [
  { id: 'first', role: 'user', parts: [{ type: 'text', text: 'Open the note.' }] },
  { id: 'before', role: 'assistant', parts: [{ type: 'text', text: 'Ready.' }] },
  { id: 'question', role: 'user', parts: [{ type: 'text', text: 'Send the reply and save it.' }] },
  { id: 'answer', role: 'assistant', parts: [{ type: 'text', text: 'The answer was lost.' }] },
]
const receipt = (change: Partial<StepResult> = {}): StepResult => ({
  teamId: 'team',
  conversationId: 'chat',
  messageId: 'question',
  status: 'finished',
  validUntil: Date.now() + 10_000,
  lines: [
    { action: 'send', outcome: 'sent' },
    { action: 'save', outcome: 'uncertain' },
    { action: 'delete', outcome: 'skipped' },
  ],
  ...change,
})

function rig(legacy = false) {
  const ipc = Object.assign(new EventEmitter(), { invoke: () => Promise.resolve(null) })
  const bridge = createSkybergaPreloadApi(ipc, true)

  if (legacy && bridge) Reflect.deleteProperty(bridge.host, 'onStepResult')
  Object.assign(dom, { mexericaSkyberga: bridge })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  const box = document.createElement('div')

  document.body.append(box)
  const root = createRoot(box)

  roots.push(root)

  const render = (extra: Partial<Tab> = {}, teamId = 'team') => {
    const tab = {
      id: 'tab',
      title: 'Notes',
      sessionId: 'chat',
      messages,
      connected: true,
      streaming: false,
      streamId: null,
      error: null,
      autoResumeAttempts: 0,
      credentialAccess: {},
      runtimeState: {
        schemaVersion: 2,
        state: 'idle',
        phase: 'idle',
        epoch: 'e',
        providerEpoch: 'p',
      },
      ...extra,
    } as Tab

    return act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(ConversationMessageList, {
            tab,
            teamId,
            lastMsg: tab.messages.at(-1),
            now: 0,
            statusLabel: null,
            hasEarlier: false,
            isTeamAdmin: false,
            captureEarlierAnchor: () => undefined,
            onRequestFeedbackComment: () => undefined,
          }),
        ),
      ),
    )
  }
  const update = (value: unknown) =>
    act(() => {
      ipc.emit(STEP_RESULT_IPC, {}, value)
    })
  const notice = () => box.querySelector('[data-quote-ignore][data-skyberga-result]')

  return { box, render, update, notice, ipc }
}

test('only the original request gets the local lines, outside any fold and without controls', async () => {
  const { box, render, update, notice } = rig()
  const before = structuredClone(messages)

  await render()
  assert.equal(notice(), null)
  await update(receipt({ status: 'running', lines: [] }))
  assert.ok(notice()?.textContent?.includes('Your original request is still running.'))
  await update(receipt())
  const result = notice()

  assert.ok(result)
  assert.ok(result.classList.contains('bg-surface-muted'))
  assert.equal(box.querySelector('[data-message-id="question"]')?.nextElementSibling, result)
  assert.equal(result.closest('details, [data-message-id]'), null)
  assert.equal(result.querySelector('button,a,input'), null)
  assert.equal(result.querySelectorAll('li').length, 3)
  assert.match(result.textContent ?? '', /marked the message as sent.*Not confirmed.*Not done/)
  assert.deepEqual(messages, before)
  await update(receipt({ status: 'unknown', lines: [] }))
  assert.match(notice()?.textContent ?? '', /couldn’t confirm.*won’t repeat/)
  assert.ok(notice()?.querySelector('svg.text-status-warning'))
  assert.equal(notice()?.querySelector('.lucide-list-checks'), null)
  await update(null)
  assert.equal(notice(), null)
})

test('the goals and every doubt stay visible; a disclosure holds only the other steps', async () => {
  const { render, update, notice } = rig()

  await render()
  await update(
    receipt({
      lines: [
        { action: 'open', outcome: 'changed' },
        { action: 'type', outcome: 'uncertain' },
        { action: 'message', outcome: 'noNotice' },
        { action: 'open', outcome: 'skipped' },
        { action: 'note', outcome: 'skipped' },
      ],
    }),
  )
  const main = notice()?.querySelector('[role="status"]')
  const details = notice()?.querySelector('details')

  assert.equal(main?.querySelectorAll('li').length, 3)
  assert.match(
    main?.textContent ?? '',
    /Not confirmed.*Message.*notice unavailable.*Note.*Not done/,
  )
  assert.doesNotMatch(main?.textContent ?? '', /You cancelled/)
  assert.equal(details?.querySelectorAll('li').length, 2)
  assert.equal(details?.querySelector('summary')?.textContent, 'Other steps')
  assert.equal(details?.open, false)
})

test('old preloads, other views and stale or malformed updates show no result', async () => {
  const legacy = rig(true)

  await legacy.render()
  await legacy.update(receipt())
  assert.equal(legacy.notice(), null)
  const { render, update, notice, ipc } = rig()

  await render()
  for (const value of [
    receipt({ conversationId: 'other' }),
    receipt({ teamId: 'other' }),
    receipt({ messageId: 'removed' }),
    receipt({ messageId: 'answer' }),
    receipt({ validUntil: Date.now() - 1 }),
    receipt({ validUntil: Date.now() + 90_000 }),
    { ...receipt(), screen: {} },
  ]) {
    await update(value)
    assert.equal(notice(), null)
  }
  await update(receipt())
  assert.ok(notice())
  await render({ readOnly: true })
  assert.equal(ipc.listenerCount(STEP_RESULT_IPC), 0)
  assert.equal(notice(), null)
  await render({ foreign: true })
  await update(receipt())
  assert.equal(notice(), null)
  await render()
  assert.equal(notice(), null)
  await update(receipt())
  assert.ok(notice())
  await render({}, 'other')
  assert.equal(notice(), null)
  await render({ sessionId: 'other' })
  await update(receipt())
  assert.equal(notice(), null)
})

test('an update expires even if the app receives no more messages', async () => {
  const { render, update, notice } = rig()

  await render()
  await update(receipt({ validUntil: Date.now() + 150 }))
  assert.ok(notice())
  await act(() => Bun.sleep(200))
  assert.equal(notice(), null)
})

test('all result labels, outcomes and status messages use the 21 app languages', () => {
  for (const { code } of LOCALES) {
    const labels = { ...RESULT_ACTION_PT_BR, ...RESULT_PT_BR }
    const translated =
      code === 'en' ? null : { ...RESULT_ACTION_LOCALES[code], ...RESULT_LOCALES[code] }

    for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
      const text = sky(key, undefined, code)

      assert.ok(text.trim())
      assert.equal(text, translated ? translated[key] : englishText(key))
      assert.doesNotMatch(text, /[|{}]|skyberga_steps|notice_unavailable|mcp__/u)
    }
  }
})
