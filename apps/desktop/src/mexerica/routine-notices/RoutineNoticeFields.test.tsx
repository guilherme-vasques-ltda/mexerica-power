import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { RoutineNoticeOperation } from '../trigger-editor/routineNoticeContract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { RoutineNoticeFields } = await import('./RoutineNoticeFields')
const body = () => dom.document.body as unknown as HTMLElement
const button = (name: string) =>
  [...body().querySelectorAll('button')].find((node) => node.textContent?.trim() === name)
const wait = () => act(() => Bun.sleep(50))
const key = 'a'.repeat(64)
const triggerId = 'b'.repeat(24)

async function fixture(
  run: (requests: RoutineNoticeOperation[]) => Promise<void>,
  opt = { active: false, failure: false, unsaved: false },
) {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const requests: RoutineNoticeOperation[] = []
  let active = opt.active

  dom.document.body.append(node)

  Object.assign(dom, {
    api: {
      mexericaHome: async (_team: string, op: RoutineNoticeOperation) => {
        requests.push(op)
        if (op.action === 'set') active = op.destinationKey !== null

        return {
          ok: true,
          value: {
            active,
            configured: active,
            destination: { label: 'owner@example.com', key },
            latest: active && opt.failure ? 'failed' : null,
          },
        }
      },
    },
  })

  try {
    await act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <RoutineNoticeFields teamId="local-team" triggerId={triggerId} unsaved={opt.unsaved} />
        </QueryClientProvider>,
      ),
    )
    await wait()
    await run(requests)
  } finally {
    await act(() => root.unmount())
    client.clear()
    node.remove()
  }
}

test('asking for a verification code does not turn on the notice', async () => {
  await fixture(async (requests) => {
    assert.match(body().textContent, /owner@example.com/u)
    assert.equal(button('Enable')?.disabled, false)
    await act(() => button('Enable')?.click())
    await wait()
    assert.deepEqual(
      requests.map(({ kind, action }) => [kind, action]),
      [
        ['routineNotice', undefined],
        ['routineNotice', 'code'],
      ],
    )
    assert.match(body().textContent, /Email code/u)
    assert.equal(button('Confirm')?.disabled, true)
  })
})

test('the editor shows a failed last notice and allows revocation with unsaved changes', async () => {
  await fixture(
    async (requests) => {
      assert.match(body().textContent, /Delivery failed/u)
      await act(() => button('Turn off')?.click())
      await wait()
      const revoked = requests.find((operation) => operation.action === 'set')

      assert.ok(revoked?.action === 'set')
      assert.equal(revoked.destinationKey, null)
      assert.equal(button('Turn off'), undefined)
      assert.equal(button('Enable')?.disabled, true)
    },
    { active: true, failure: true, unsaved: true },
  )
})
