import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, Fragment } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')
const { createRoot } = await import('react-dom/client')
const { KeyForm } = await import('./AgentConnectForms')
const { CapyCaptainPage } = await import('./CapyCaptainPage')
const { PersonalCapy } = await import('./PersonalCapy')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')

const failure = (code: string, reason: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'No', details: { reason } })}`)

async function shown(
  element: Parameters<ReturnType<typeof createRoot>['render']>[0],
  run: (container: HTMLElement, wait: () => Promise<void>) => Promise<void>,
) {
  const node = dom.document.createElement('div')
  const container = node as unknown as HTMLElement

  dom.document.body.append(node)
  const root = createRoot(container)
  const wait = async () => {
    for (let i = 0; i < 5; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }

  try {
    await act(async () => {
      root.render(
        createElement(CurrentUserContext.Provider, { value: { id: 'user' } as never }, element),
      )
    })
    await wait()
    await run(container, wait)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    node.remove()
  }
}

function serve(answer: (op: BridgeOp) => unknown) {
  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: async (_team: string, op: BridgeOp) => answer(op),
    },
  })
}

test('each key form labels its own field', async () => {
  const form = () => createElement(KeyForm, { provider: 'capy', busy: false, onSubmit: () => {} })

  await shown(createElement(Fragment, null, form(), form()), async (container) => {
    const forms = [...container.querySelectorAll('form')]
    const fields = forms.map((item) => item.querySelector('input')!)

    assert.equal(new Set(fields.map((field) => field.id)).size, 2)
    for (const [index, item] of forms.entries()) {
      const field = fields[index]!
      const help = field.getAttribute('aria-describedby')

      assert.equal(item.querySelector('label')!.getAttribute('for'), field.id)
      assert([...item.querySelectorAll('p')].some((line) => line.id === help))
    }
  })
})

test('the key form leaves when the server stops offering Capy', async () => {
  let offered = 3

  serve((op) => {
    if (op.kind === 'capabilities') return { personalCapy: offered }
    throw failure('agent_unauthorized', 'key_refused')
  })
  await shown(
    createElement(CapyCaptainPage, { teamId: 'team-withdrawn' }),
    async (container, wait) => {
      assert(container.querySelector('input[type="password"]'))
      offered = 2
      await act(async () => {
        void queryClient.invalidateQueries()
      })
      await wait()
      assert.match(container.textContent, /No access/)
      assert.equal(container.querySelector('input[type="password"]'), null)
    },
  )
})

test('the sidebar says why a key saved under another server key is refused', async () => {
  serve((op) => {
    if (op.kind === 'capabilities') return { personalCapy: 3 }
    throw failure('credential_key_mismatch', 'key_refused')
  })
  await shown(createElement(PersonalCapy, { teamId: 'team-mismatch' }), async (container) => {
    assert.match(
      container.querySelector('[role="status"]')?.textContent ?? '',
      /Capy did not accept the key/,
    )
  })
})
