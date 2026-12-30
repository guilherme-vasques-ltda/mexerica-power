import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeInstance, RuntimeLoginStatus } from '../../types/runtime'

// Run with: cd apps/desktop && bun test src/views/settings/useRuntimeLogin.test.tsx

const notes: { title: unknown; description: unknown; timeoutMs: number | undefined }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    info: (title: unknown, description: unknown, opts?: { timeoutMs?: number }) => {
      notes.push({ title, description, timeoutMs: opts?.timeoutMs })
    },
    success: mock(),
    error: mock(),
    apiError: mock(),
  },
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
browser.Event = dom.Event
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let reply: Partial<RuntimeLoginStatus> = {}

Object.assign(dom, {
  api: {
    atlasStartRuntimeLogin: async () => ({
      attemptId: 'a',
      expiresAt: '2099-01-01T00:00:00Z',
      state: 'connected',
      ...reply,
    }),
  },
})

const { useRuntimeLogin } = await import('./useRuntimeLogin')
const { createRoot } = await import('react-dom/client')

async function signIn(provider: string, modelState?: RuntimeLoginStatus['modelState']) {
  notes.length = 0
  reply = modelState ? { modelState } : {}
  const order: string[] = []
  const instance = { id: 'rt1', provider, label: 'Pi' } as unknown as RuntimeInstance
  const Probe = () => {
    useRuntimeLogin('t1', instance, () => order.push(`connected after ${notes.length}`), true)

    return null
  }
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(Probe))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  await act(() => root.unmount())

  return order
}

test('a Pi sign-in whose saved model is gone leaves a note that outlives the closing dialog', async () => {
  const order = await signIn('pi', {
    savedModel: 'gemini-exemplo-pro',
    availability: 'unavailable',
  })

  assert.deepEqual(order, ['connected after 1'], 'the note is up before the dialog closes')
  assert.equal(notes.length, 1)
  assert.equal(notes[0]?.title, 'Saved model unavailable')
  assert.match(String(notes[0]?.description), /^gemini-exemplo-pro isn’t offered right now\./u)
  assert.match(String(notes[0]?.description), /Your choice stays saved\./u)
  assert.equal(notes[0]?.timeoutMs, 0, 'it stays until the person dismisses it')
})

test('an available, unknown or absent model state, or another provider, leaves no note', async () => {
  for (const [provider, state] of [
    ['pi', { savedModel: 'gemini-exemplo-pro', availability: 'available' }],
    ['pi', { savedModel: 'gemini-exemplo-pro', availability: 'unknown' }],
    ['pi', undefined],
    ['opencode', { savedModel: 'gemini-exemplo-pro', availability: 'unavailable' }],
  ] as const) {
    assert.deepEqual(
      await signIn(provider, state),
      ['connected after 0'],
      `${provider} ${state?.availability}`,
    )
  }
})

test('only a key sent to the completed attempt reports a saved-key sign-in', async () => {
  const fixtures = [
    { answer: 'key', completeAttempt: 'a', expected: 'key' },
    { answer: 'key', completeAttempt: 'a', expected: 'unknown' },
    { answer: 'browser code', completeAttempt: 'a', expected: 'account' },
    { answer: 'key', completeAttempt: 'b', expected: 'account' },
  ]

  for (const { answer, completeAttempt, expected } of fixtures) {
    reply = { state: 'awaiting_authorization' }
    let login: ReturnType<typeof useRuntimeLogin> | undefined
    const methods: string[] = []
    const instance = { id: 'rt1', provider: 'codex', label: 'Codex' } as RuntimeInstance
    const Probe = () => {
      login = useRuntimeLogin('t1', instance, (method) => methods.push(method), true)

      return null
    }
    const container = dom.document.createElement('div')
    const root = createRoot(container as unknown as HTMLElement)
    const expiresAt = '2099-01-01T00:00:00Z'

    Object.assign(Reflect.get(dom, 'api'), {
      atlasSubmitRuntimeLoginCode: async () => {
        if (expected === 'unknown') throw new Error('Lost response')

        return {
          attemptId: 'a',
          expiresAt,
          state: 'awaiting_authorization',
          codeSubmitted: true,
        }
      },
      atlasGetRuntimeLogin: async () => ({
        attemptId: completeAttempt,
        expiresAt,
        state: 'connected',
      }),
    })
    try {
      await act(async () => root.render(createElement(Probe)))
      assert.equal(login?.login?.attemptId, 'a')
      await act(async () => {
        const sent = login!.submitCode(answer, answer === 'key' ? 'key' : undefined)

        if (expected === 'unknown') await assert.rejects(sent, /Lost response/u)
        else await sent
      })
      assert.deepEqual(methods, [], 'the submission alone does not complete the sign-in')
      await act(async () => new Promise((resolve) => setTimeout(resolve, 2_030)))
      assert.deepEqual(methods, [expected])
    } finally {
      reply = {}
      await act(() => root.unmount())
    }
  }
})
