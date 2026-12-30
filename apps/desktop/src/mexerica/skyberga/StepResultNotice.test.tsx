// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { skybergaFixtures } from '../../../../../packages/skyberga/src/fixtures.ts'
import { SKYBERGA_IPC } from '../../../../../packages/skyberga/src/v1.3.ts'
import { BAR_IPC, HOST_IPC } from '../../../electron/main/mexerica/skyberga/host-wire.ts'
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
const { DesktopHud } = await import('./DesktopHud')
const { barView, NO_ACTIVITY } = await import('./bar-view.ts')
const { useEndedJobs } = await import('./useEndedJobs.ts')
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

test('a late notice cannot cover the identical goals of another job', async () => {
  const box = document.createElement('div')
  const root = createRoot(box)
  const first = '00000000-0000-4000-8000-000000000001'
  const second = '00000000-0000-4000-8000-000000000002'
  const job = {
    over: true,
    yours: false,
    goals: [{ action: 'save', outcome: 'uncertain' }],
  } as const

  roots.push(root)
  function Jobs({
    step,
    notice,
    running,
    paused,
    sessionId,
  }: {
    step: string
    notice?: string
    running?: boolean
    paused?: boolean
    sessionId: string
  }) {
    const { update, kept } = useEndedJobs(
      {
        ...NO_ACTIVITY,
        job: {
          ...job,
          goals: running ? [{ action: 'save', outcome: 'waiting' }] : [...job.goals],
          over: !running,
          receiptId: step,
        },
      },
      sessionId,
      (id) => notice !== undefined && id === notice,
    )
    const view = barView({
      snapshot: paused ? skybergaFixtures.paused_human : skybergaFixtures.idle,
      update,
      kept,
    })

    return `${view.results.length}/${view.results[0]?.text.endsWith('× 2') ?? false}/${Boolean(view.left)}`
  }
  const show = (step: string, extra: Partial<Parameters<typeof Jobs>[0]> = {}) =>
    act(() => root.render(createElement(Jobs, { step, sessionId: 'live', ...extra })))

  await show(first)
  assert.equal(box.textContent, '1/false/false')
  await show(first, { notice: second })
  assert.equal(box.textContent, '1/false/false', 'notice arrives before the matching bar event')
  await show(second, { running: true })
  assert.equal(box.textContent, '1/false/false', 'uncertainty survives the next long job')
  await show(second, { running: true, paused: true, notice: first })
  assert.equal(
    box.textContent,
    '0/false/true',
    'the earlier matching notice still owns its own rows',
  )
  await show(second, { running: true, paused: true })
  assert.equal(
    box.textContent,
    '1/false/true',
    'pause keeps its own unfinished job and prior doubt',
  )
  await show(second)
  assert.equal(box.textContent, '1/true/false', 'bar event arrives before the matching notice')
  await show(second, { notice: second })
  assert.equal(box.textContent, '1/false/false', 'only the earlier uncertain goal remains')
  await show(second)
  assert.equal(box.textContent, '1/true/false', 'the generic rows return when the notice expires')
  await show(second, { sessionId: 'new-session' })
  assert.equal(box.textContent, '1/false/false', 'earlier uncertainty is not transferred')
})

test('the dedicated HUD shows one result below its bar, with no conversation message or second list', async () => {
  const ipc = Object.assign(new EventEmitter(), {
    async invoke(channel: string, request?: { type?: string }) {
      if (channel === HOST_IPC && request?.type === 'context') return 'chat'
      if (channel === SKYBERGA_IPC.getSnapshot) return skybergaFixtures.idle

      return null
    },
  })

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc, true) })
  const box = document.createElement('div')

  document.body.append(box)
  const root = createRoot(box)

  roots.push(root)
  const receiptId = '00000000-0000-4000-8000-000000000001'

  await act(() => root.render(createElement(DesktopHud)))
  await act(() => {
    ipc.emit(
      BAR_IPC,
      {},
      {
        ...NO_ACTIVITY,
        halt: 'stopped',
        job: {
          receiptId,
          over: true,
          yours: false,
          goals: [{ action: 'save', outcome: 'uncertain' }],
        },
      },
    )
  })
  assert.ok(box.querySelector('[data-bar-results]'))
  const update = async (value: unknown) =>
    act(() => {
      ipc.emit(STEP_RESULT_IPC, {}, value)
    })
  const result = () => box.querySelector('[data-skyberga-result]')

  await update(receipt({ conversationId: 'different' }))
  assert.equal(result(), null)
  await update(receipt({ status: 'running', lines: [], receiptId }))
  assert.ok(result())
  assert.ok(box.querySelector('[data-bar-results]'))
  await update(receipt({ receiptId }))
  assert.ok(result())
  assert.match(result()?.textContent ?? '', /I checked the record without repeating any steps/u)
  assert.equal(box.querySelector('[data-message-id]'), null)
  assert.equal(box.querySelector('[data-bar-results]'), null)
  assert.equal(box.querySelector('[data-bar-job-close]'), result()?.querySelector('button'))
  await update(null)
  assert.equal(result(), null)
  assert.ok(box.querySelector('[data-bar-results]'))
  const nextId = '00000000-0000-4000-8000-000000000002'

  await act(() => {
    ipc.emit(
      BAR_IPC,
      {},
      {
        ...NO_ACTIVITY,
        job: {
          receiptId: nextId,
          over: true,
          yours: false,
          goals: [{ action: 'message', outcome: 'uncertain' }],
        },
      },
    )
  })
  const next = receipt({
    messageId: 'next-question',
    receiptId: nextId,
    lines: Array.from({ length: 20 }, () => ({ action: 'message', outcome: 'uncertain' })),
  })

  await update(next)
  assert.equal(result()?.querySelectorAll('li').length, 20)
  assert.ok(result()?.querySelector('.overflow-y-auto'))
  assert.equal(box.querySelectorAll('[data-bar-job-close]').length, 1)
  const close = result()?.querySelector<HTMLButtonElement>('[data-bar-job-close]')

  assert.ok(close)
  await act(() => close.click())
  assert.equal(result(), null)
  assert.equal(box.querySelectorAll('[data-bar-results] li').length, 1)
  assert.match(box.querySelector('[data-bar-results]')?.textContent ?? '', /Saving changes/)
  await update(next)
  assert.equal(result(), null, 'renewal does not reopen a result that was dismissed')
  await update(receipt({ messageId: 'another-question' }))
  assert.ok(result(), 'dismissing this request does not dismiss the next one')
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
