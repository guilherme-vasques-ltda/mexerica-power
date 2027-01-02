import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { renderUi } from '../project-workspaces/ui-test-fixtures.tsx'

import { BrowserActivity, BrowserReply } from './BrowserReply.tsx'
import { browserReplyActivity } from './replyActivity.ts'

import type { BrowserLiveRequest, BrowserLiveTab } from '../../../shared/mexerica/browser-profiles'
import type { Message } from '../../components/agent/panel/model'
import type { ToolPart } from '../../components/agent/panel/parts'
import type { BrowserStep } from './replyActivity'

const steps: BrowserStep[] = [
  { operation: 'nuphos-one', action: 'open', state: 'done', mode: 'local' },
]
const scope = { team: 't1', session: 's1' }
const tab: BrowserLiveTab = {
  id: 41,
  origin: 'https://shop.example/secret?token=private',
  profile: 'Private title',
  step: 'open',
  paused: false,
  dockTab: 'tab-1',
  execution: { operation: 'nuphos-one', turn: 'turn-1' },
  previewAllowed: true,
  captureRevision: 1,
}

const reply = (id: string, ...actions: string[]): Message => ({
  id,
  role: 'assistant',
  parts: actions.map((action, i) => ({
    type: 'tool',
    toolCallId: `nuphos-${id}-${i}`,
    toolName: 'local_browser',
    state: 'output-available',
    input: { action, url: 'https://secret.example/path', fields: ['not a browser step'] },
  })),
})

test('each reply keeps its own seven actions and a repeat cannot claim a live operation', () => {
  const first = reply('a', 'open', 'look', 'look', 'act', 'act', 'navigate', 'look', 'verify')
  const prompt: Message = { id: 'prompt', role: 'user', parts: [] }
  const second = reply('b', 'open', 'tabs', 'status')
  const next = browserReplyActivity([first, prompt, second])

  assert.equal(next.latest, 'b')
  assert.equal(next.byMessage.get('a')?.length, 7)
  assert.equal(next.byMessage.get('a')?.at(-1)?.action, 'verify')
  assert.deepEqual(
    next.byMessage.get('b')?.map((step) => step.action),
    ['open'],
  )
  assert.equal(JSON.stringify([...next.byMessage.values()]).includes('secret.example'), false)
  assert.equal(browserReplyActivity([first, prompt]).latest, undefined)
  assert.equal(browserReplyActivity([first, second], 'new-stream').latest, undefined)
  assert.equal(browserReplyActivity([first, second], 'b').latest, 'b')
  assert.ok(
    browserReplyActivity([first, { ...first, id: 'duplicate' }]).duplicates.has('nuphos-a-7'),
  )
})

test('successful local actions from older servers still identify the browser source', () => {
  const message = reply('legacy', 'handoff')
  const part = message.parts[0] as ToolPart

  part.output = { ok: true }
  const latest = browserReplyActivity([message]).byMessage.get(message.id)?.at(-1)

  assert.equal(latest?.mode, 'local')
})

test('only the matching local tab can be opened or handed over, with no image while in its dock', async () => {
  const requests: BrowserLiveRequest[] = []
  const listeners = new Set<() => void>()
  let current = tab
  let intersect: ((visible: boolean) => void) | undefined
  const setup = async () => {
    Object.assign(window.api, {
      onBrowserLiveChanged(listener: () => void) {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
      async browserLive(req: BrowserLiveRequest) {
        requests.push(req)
        if (req.action === 'open') current = { ...current, dockVisible: true }
        if (req.action === 'pause') current = { ...current, paused: true, origin: '' }
        if (req.action === 'resume') current = tab

        return { tabs: [current], frame: 'data:image/jpeg;base64,YWJj' }
      },
    })
    Object.defineProperty(window, 'IntersectionObserver', {
      value: class {
        constructor(cb: (rows: { isIntersecting: boolean }[]) => void) {
          intersect = (isIntersecting) => cb([{ isIntersecting }])
        }
        observe() {}
        disconnect() {
          intersect = undefined
        }
      },
    })

    return <BrowserReply scope={scope} steps={steps} operation="nuphos-one" active />
  }

  await renderUi(setup, async ({ body, click, render }) => {
    assert.equal(requests[0].operation, 'nuphos-one')
    assert.ok(body.textContent.includes('This computer'))
    assert.ok(body.textContent.includes('shop.example'))
    assert.ok(!body.textContent.includes('token=private'))
    assert.ok(!body.textContent.includes('Private title'))
    assert.equal(
      requests.some((req) => req.action === 'frame'),
      false,
    )
    await act(async () => intersect?.(true))
    assert.deepEqual(requests.at(-1), {
      ...scope,
      action: 'frame',
      id: 41,
      operation: 'nuphos-one',
      turn: 'turn-1',
    })
    assert.ok(body.querySelector('img'))
    await act(async () => {
      current = { ...tab, previewAllowed: false, captureRevision: 2 }
      for (const listener of listeners) listener()
    })
    assert.equal(body.querySelector('img'), null)
    await click('Expand')
    assert.equal(requests.at(-1)?.action, 'open')
    assert.equal(body.querySelector('img'), null)
    assert.ok(!body.textContent.includes('Take over'))
    await act(async () => {
      current = tab
      for (const listener of listeners) listener()
    })
    await click('Take over')
    assert.equal(requests.at(-1)?.action, 'pause')
    assert.ok(body.textContent.includes('You’re in control'))
    await click('Hand back to the Agent')
    assert.equal(requests.at(-1)?.action, 'resume')

    await render(
      <BrowserReply key="other" scope={scope} steps={steps} operation="nuphos-other" active />,
    )
    assert.ok(!body.textContent.includes('shop.example'))
    assert.ok(!body.textContent.includes('Take over'))
    assert.equal(body.querySelector('img'), null)
  })
})

test('managed and unknown sources are read-only and a finished summary can be opened by keyboard', async () => {
  const readOnly = (
    <BrowserActivity
      source="managed"
      steps={steps}
      active
      origin="https://cloud.example/path?secret=1"
      controls={<button type="button">Take over</button>}
    />
  )

  await renderUi(readOnly, async ({ body, render }) => {
    assert.ok(body.textContent.includes('Cloud'))
    assert.ok(body.textContent.includes('cloud.example'))
    assert.ok(!body.textContent.includes('?secret=1'))
    assert.ok(!body.textContent.includes('Take over'))
    await render(<BrowserReply steps={steps} active={false} />)
    const summary = body.querySelector('button')

    assert.ok(summary)
    assert.equal(summary.getAttribute('aria-expanded'), 'false')
    assert.equal(summary.textContent.trim(), 'Agent browserCompleted')
    await act(async () => {
      summary.focus()
      // Native buttons activate on Enter. happy-dom has no keyboard default actions.
      summary.click()
    })
    assert.equal(summary.getAttribute('aria-expanded'), 'true')
    assert.ok(body.textContent.includes('Open a web page'))
    assert.ok(!body.textContent.includes('cloud.example'))
  })
})

test('managed progress never uses local IPC and a finished=false output becomes a failed step', async () => {
  function managed(state: 'input-available' | 'output-available', finished?: boolean) {
    const message: Message = {
      id: 'cloud-reply',
      role: 'assistant',
      parts: [
        {
          type: 'tool',
          toolCallId: 'nuphos-managed',
          toolName: 'local_browser',
          state,
          input: { action: 'navigate', mode: 'managed' },
          output:
            state === 'output-available'
              ? { action: 'navigate', mode: 'managed', finished, domain: 'public.example', tab: 9 }
              : undefined,
        },
      ],
    }
    const steps = browserReplyActivity([message]).byMessage.get(message.id) ?? []

    return <BrowserReply steps={steps} scope={scope} operation="nuphos-managed" active />
  }

  let calls = 0

  await renderUi(
    async () => {
      Object.assign(window.api, {
        browserLive() {
          calls++

          return Promise.resolve({ tabs: [tab] })
        },
        onBrowserLiveChanged: () => () => {},
      })

      return managed('input-available')
    },
    async ({ body, render }) => {
      assert.ok(body.textContent.includes('Cloud'))
      assert.ok(body.textContent.includes('Working'))
      await render(managed('output-available', true))
      assert.ok(body.textContent.includes('public.example'))
      await render(managed('output-available', false))
      assert.ok(body.textContent.includes('Failed'))
      assert.ok(!body.textContent.includes('public.example'))
      assert.ok(!body.textContent.includes('Take over'))
      assert.equal(calls, 0)
    },
  )
})

for (const action of ['open', 'tabs', 'status', 'record_start', 'record_stop']) {
  test(`a browser ${action} approval suppresses the previous local preview while waiting or refused`, async () => {
    const operation = 'nuphos-one'

    function approval(state: ToolPart['state'], decision?: boolean) {
      const message: Message = {
        id: 'approval',
        role: 'assistant',
        parts: [
          {
            type: 'tool',
            toolCallId: 'nuphos-previous',
            toolName: 'local_browser',
            state: 'output-available',
            input: { action: 'open', mode: 'local' },
            output: { ok: true },
          },
          {
            type: 'tool',
            toolCallId: operation,
            toolName: 'local_browser',
            state,
            input: { action, url: 'https://example.test' },
            ...(state !== 'input-available' && { approval: { id: operation, approved: decision } }),
            ...(state === 'output-available' && { output: { approved: decision } }),
          },
        ],
      }

      return (
        <BrowserReply
          steps={browserReplyActivity([message]).byMessage.get(message.id) ?? []}
          scope={scope}
          operation={browserReplyActivity([message]).byMessage.get(message.id)?.at(-1)?.operation}
          active
        />
      )
    }

    let calls = 0
    let subscriptions = 0

    await renderUi(
      async () => {
        Object.assign(window.api, {
          browserLive() {
            calls++

            return Promise.resolve({ tabs: [tab] })
          },
          onBrowserLiveChanged() {
            subscriptions++

            return () => {}
          },
        })

        return approval('approval-requested')
      },
      async ({ body, render }) => {
        await render(approval('approval-requested'))
        assert.ok(body.textContent.includes('Waiting for approval'))
        await render(approval('approval-responded', false))
        await render(approval('output-error', false))
        assert.ok(body.textContent.includes('Failed'))
        await render(approval('output-available', true))
        assert.ok(!body.textContent.includes('This computer'))
        assert.ok(!body.textContent.includes('Take over'))
        assert.equal(calls, 0)
        assert.equal(subscriptions, 0)
      },
    )
  })
}
