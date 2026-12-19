// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createQuickHostHooks } from './quick-host.ts'

const coreType = (value: unknown) => value as Parameters<typeof createQuickHostHooks>[0]

test('production host refuses unimplemented label clicks and navigation before any session or screen read', async () => {
  const forbidden = () => assert.fail('an unavailable command touched the desktop')
  const hooks = createQuickHostHooks(
    coreType({
      values: () => ({
        enabled: true,
        quick: { enabled: true, instant: true, instantInShow: true },
      }),
      controller: { grant: forbidden },
      driver: { surface: forbidden },
      capture: forbidden,
      runtime: { checkCapture: forbidden },
    }),
    forbidden,
  )

  for (const text of ['clica em Salvar', 'rola para baixo', 'abre o Safari']) {
    const result = await hooks.onQuickText?.(text)

    assert.ok(result?.handled && !result.ok, text)
    assert.equal(result.error, 'quick_unsupported')
  }
  assert.deepEqual(await hooks.onQuickText?.('explique esta página'), { handled: false })
})

test('production host refuses to open a link when the original grant or window changed during loading', async () => {
  const initial = {
    userId: 'fixture-owner',
    conversationId: 'fixture-chat',
    deviceId: 'fixture-mac',
    sessionId: 'fixture-session',
    generation: 1,
    mode: 'act',
  }

  for (const change of ['session', 'window', 'flag', 'cancel', 'none'] as const) {
    let current = initial
    let windowId = 1
    let enabled = true
    let opens = 0
    const hooks = createQuickHostHooks(
      coreType({
        values: () => ({ enabled: true, quick: { enabled: true, instant: enabled } }),
        active: () => current,
        current: (grant: typeof initial) => grant.generation === current.generation,
        controller: {
          grant: () => current,
          snapshot: () => ({ state: 'idle' }),
        },
        runtime: {
          checkCapture: () => ({
            kind: 'allowed',
            surface: { windowId, appPid: 7, identity: 'fixture-window' },
          }),
        },
      }),
      async () => {
        await Promise.resolve()
        if (change === 'session') current = { ...current, generation: 2 }
        if (change === 'window') windowId = 2
        if (change === 'flag') enabled = false

        return {
          async openExternal() {
            opens++
          },
        }
      },
    )
    const pending = hooks.onQuickText?.('abre https://example.invalid/')

    if (change === 'cancel') await hooks.onQuickText?.('cancel')
    const result = await pending

    if (change === 'none') {
      assert.equal(opens, 1)
      assert.ok(result?.handled && result.ok)
    } else {
      assert.equal(opens, 0)
      assert.ok(result?.handled && !result.ok)
      assert.equal(result.error, 'quick_stale_target')
    }
  }
})
