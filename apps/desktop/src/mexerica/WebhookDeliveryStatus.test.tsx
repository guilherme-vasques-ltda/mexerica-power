import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger, AgentTriggerWebhookDelivery } from '../api/agent-trigger-types'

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

const { createRoot } = await import('react-dom/client')
const { TriggerRow } = await import('../components/agent/summary/TriggerRow')
const { WebhookDeliveryStatus } = await import('./WebhookDeliveryStatus')
const { formatWebhookDeliveryTime, webhookDeliverySummary } = await import('./webhookDeliveryLabel')

const AT = '2026-12-16T12:00:00Z'
const noop = () => {
  /* intentional no-op */
}

async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  await act(async () => {
    createRoot(container as unknown as HTMLElement).render(element)
  })

  return container
}

test('webhookDeliverySummary formats every status and reason cleanly', () => {
  const cases: [AgentTriggerWebhookDelivery, string][] = [
    [
      { status: 'filtered', reason: 'field_missing', filterPath: 'event.type', at: AT },
      'Filtered: missing field (event.type)',
    ],
    [{ status: 'filtered', reason: 'field_missing', at: AT }, 'Filtered: missing field'],
    [
      { status: 'filtered', reason: 'value_mismatch', filterPath: 'action', at: AT },
      'Filtered: value mismatch (action)',
    ],
    [{ status: 'filtered', reason: 'value_mismatch', at: AT }, 'Filtered: value mismatch'],
    [{ status: 'filtered', at: AT }, 'Filtered'],
    [{ status: 'held', at: AT }, 'Held (minimum interval)'],
    [{ status: 'held', reason: 'invalid_json', at: AT }, 'Held (minimum interval, invalid JSON)'],
    [{ status: 'paused', reason: 'trigger_disabled', at: AT }, 'Disabled'],
    [{ status: 'paused', reason: 'paused', at: AT }, 'Paused'],
    [{ status: 'failed', reason: 'invalid_secret', at: AT }, 'Invalid secret'],
    [{ status: 'failed', reason: 'invalid_json', at: AT }, 'Invalid JSON'],
    [{ status: 'failed', reason: 'rate_limited', at: AT }, 'Rate limited'],
    [{ status: 'failed', reason: 'unavailable', at: AT }, 'Delivery failed'],
    [{ status: 'fired', reason: 'invalid_json', at: AT }, 'Fired (invalid JSON)'],
    [{ status: 'fired', at: AT }, 'Fired'],
  ]

  for (const [delivery, expected] of cases) {
    assert.equal(webhookDeliverySummary(delivery), expected)
  }
})

test('formatWebhookDeliveryTime ignores invalid timestamps', () => {
  assert.equal(formatWebhookDeliveryTime(undefined), undefined)
  assert.equal(formatWebhookDeliveryTime('not-a-date'), undefined)
  assert.ok(formatWebhookDeliveryTime(AT))
})

test('WebhookDeliveryStatus renders warning tone for failed deliveries and time element', async () => {
  const container = await mount(
    createElement(WebhookDeliveryStatus, {
      delivery: { status: 'failed', reason: 'invalid_json', at: AT },
    }),
  )

  const paragraph = container.querySelector('p')

  assert.ok(paragraph?.className.includes('text-status-warning'))
  assert.ok(container.textContent?.includes('Last webhook: Invalid JSON'))
  assert.equal(container.querySelector('time')?.getAttribute('dateTime'), AT)
})

test('TriggerRow shows lastWebhookDelivery for webhook triggers and omits it when absent', async () => {
  const baseWebhook: AgentTrigger = {
    id: 'trg-wh-1',
    userId: 'u-1',
    name: 'Deploy hook',
    triggerType: 'webhook',
    messageTemplate: 'Handle {{payload}}',
    enabled: true,
    canManage: true,
    createdAt: AT,
    updatedAt: AT,
  }

  const withoutDelivery = await mount(
    createElement(TriggerRow, {
      trigger: baseWebhook,
      open: false,
      busy: false,
      onToggleOpen: noop,
      onToggle: noop,
    }),
  )

  assert.ok(!withoutDelivery.textContent?.includes('Last webhook:'))

  const withDelivery = await mount(
    createElement(TriggerRow, {
      trigger: {
        ...baseWebhook,
        lastWebhookDelivery: {
          status: 'filtered',
          reason: 'value_mismatch',
          filterPath: 'action',
          at: AT,
        },
      },
      open: false,
      busy: false,
      onToggleOpen: noop,
      onToggle: noop,
    }),
  )

  assert.ok(
    withDelivery.textContent?.includes('Last webhook: Filtered: value mismatch (action)'),
    withDelivery.textContent ?? '',
  )
})
