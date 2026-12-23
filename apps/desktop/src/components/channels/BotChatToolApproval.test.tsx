// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const decided: unknown[][] = []
let refuse = false
let delivery: 'pending' | 'failed' = 'pending'

mock.module('../../api', () => ({
  isNetworkError: () => false,
  isSessionRejected: () => false,
  decideErrorToast: () => null,
  api: {
    agentDecideToolApproval: (...args: unknown[]) => {
      decided.push(args)

      if (refuse) return Promise.reject(new Error('request_expired'))

      return Promise.resolve(args[4] ? { ok: true, late: true, delivery } : { ok: true })
    },
  },
}))

const { BotChatToolApproval } = await import('./BotChatToolApproval')

test('the owner allows or denies a waiting tool call from the Bot chat', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const timed: string[] = []
  let acceptTimedDecision = false
  const render = (
    waitId: string,
    { late = false, offer }: { late?: boolean; offer?: unknown } = {},
  ) =>
    act(() =>
      root.render(
        createElement(BotChatToolApproval, {
          key: waitId,
          teamId: 'team',
          botId: 'bot',
          ...(offer
            ? {
                planStatus: {
                  offer,
                  decide: (answer) => {
                    timed.push(answer)

                    return Promise.resolve(acceptTimedDecision)
                  },
                },
              }
            : {}),
          approval: {
            waitId,
            toolCallId: 'call-1',
            title: 'Bash',
            description: 'Remove the web pod',
            input: { command: 'kubectl delete pod web' },
            at: 1,
            ...(late && { persistent: true as const, timedOut: true as const }),
          },
        }),
      ),
    )
  const buttons = () => [...container.querySelectorAll('button')] as unknown as HTMLElement[]

  try {
    await render('w1')
    assert.match(container.textContent ?? '', /Bash/)
    assert.match(container.textContent ?? '', /Remove the web pod/)
    assert.match(container.textContent ?? '', /kubectl delete pod web/)
    await act(async () => buttons()[0]!.click())
    assert.deepEqual(decided, [['bot', 'call-1', 'team', 'allow']])
    // Sent, the card leaves at once; the runtime drops the request after.
    assert.equal(buttons().length, 0)

    await render('w2')
    refuse = true
    await act(async () => buttons()[1]!.click())
    assert.deepEqual(decided.at(-1), ['bot', 'call-1', 'team', 'reject'])
    // Refused, it comes back to be answered again.
    assert.equal(buttons().length, 2)

    refuse = false
    await render('w3', { late: true })
    assert.match(container.textContent ?? '', /The tool stopped waiting. Nothing was run./)
    const approve = buttons()[0]!
    const before = decided.length

    await act(async () => {
      approve.click()
      approve.click()
    })
    assert.equal(decided.length, before + 1)
    assert.deepEqual(decided.at(-1)?.slice(0, 4), ['bot', 'call-1', 'team', 'allow'])
    assert.equal((decided.at(-1)?.[4] as { waitId: string }).waitId, 'w3')
    assert.match(container.textContent ?? '', /Answered after the timeout/)
    assert.equal(buttons().length, 0)

    delivery = 'failed'
    await render('w4', { late: true })
    await act(async () => buttons()[0]!.click())
    assert.match(container.textContent ?? '', /Could not send your answer/)
    assert.equal(buttons().length, 0)

    await render('w5', {
      offer: {
        capability: 'plan-status-approval-v1',
        planRef: '00000027',
        botName: 'Example Bot',
        waitUntil: Date.now() + 120_000,
        sevenDaysUntil: Date.now() + 7 * 86_400_000,
      },
    })
    assert.match(container.textContent ?? '', /View progress for plan 00000027/)
    assert.match(container.textContent ?? '', /Authorization required/)
    assert.match(container.textContent ?? '', /This request expires at/)
    assert.doesNotMatch(container.textContent ?? '', /Bash|kubectl|Always/)
    assert.equal(
      container.querySelector('[role="radio"][aria-checked="true"]')?.textContent,
      'Only this time',
    )
    await act(async () =>
      buttons()
        .find((button) => button.textContent === 'Confirm')!
        .click(),
    )
    assert.deepEqual(timed, ['once'])
    assert.match(container.textContent ?? '', /View progress for plan 00000027/)
    const seven = container.querySelector<HTMLElement>('[role="radio"]:not([aria-checked="true"])')

    assert.ok(seven)
    await act(async () => seven.click())
    assert.match(container.textContent ?? '', /Expected expiry/)
    acceptTimedDecision = true
    await act(async () =>
      buttons()
        .find((button) => button.textContent === 'Confirm')!
        .click(),
    )
    assert.deepEqual(timed, ['once', 'sevenDays'])
    assert.equal(buttons().length, 0)

    // Past the two minutes the server gives no duration, so the card stops offering one.
    await render('w6', {
      offer: {
        capability: 'plan-status-approval-v1',
        planRef: '00000027',
        waitUntil: Date.now() - 1,
        sevenDaysUntil: Date.now() + 7 * 86_400_000,
      },
    })
    assert.equal(container.querySelectorAll('[role="radio"]').length, 1)
    assert.doesNotMatch(container.textContent ?? '', /7 days|This request expires at/)
    await act(async () =>
      buttons()
        .find((button) => button.textContent === 'Confirm')!
        .click(),
    )
    assert.deepEqual(timed, ['once', 'sevenDays', 'once'])
  } finally {
    await act(() => root.unmount())
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
})
