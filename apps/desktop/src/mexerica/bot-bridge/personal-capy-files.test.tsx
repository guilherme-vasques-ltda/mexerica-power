import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { StoredFile } from '../files/contract'
import type { Captain } from './personal-capy-queries'

const dom = new Window({ url: 'https://app.invalid/' })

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
const { CapyHistory } = await import('./PersonalCapyDetails')
const { CapyOrigin } = await import('./PersonalCapyOrigin')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { toastManager } = await import('../../components/ui/toast')
const { queryClient } = await import('../../lib/query/client')
const { capyConnectionState } = await import('./personal-capy-session')

const captain: Captain = {
  id: 'jam_example',
  projectId: 'orchard',
  name: 'Orchard',
  status: 'idle',
  description: '',
}
const revision = 'a'.repeat(64)
const scope = () => ({
  teamId: '0'.repeat(24),
  userId: 'user',
  epoch: 1,
  connectionVersion: capyConnectionState().version,
})
const apiError = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'Refused' })}`)

type Save = Extract<BridgeOp, { kind: 'capy-save-file' }>

function fakeBridge(offer: boolean) {
  const server = {
    file: { id: 'file_1', name: 'Report.pdf', size: 2000, type: 'application/pdf', version: 'v1' },
    reachable: true,
    answer: (_op: Save): Promise<unknown> =>
      Promise.resolve({ file: { id: 'drive_1' }, existing: false }),
    saves: [] as Save[],
    histories: [] as { files?: true }[],
  }

  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: async (_team: string, op: BridgeOp) => {
        if (op.kind === 'capabilities') return { personalCapy: 3, ...(offer && { capyFiles: 1 }) }
        if (op.kind === 'capy-captains')
          return {
            connected: true,
            revision,
            items: [],
            chosen: server.reachable && op.pinned?.length ? [captain] : [],
            cursor: null,
          }
        if (op.kind === 'capy-history') {
          server.histories.push(op)

          return {
            captain,
            cursor: null,
            beforeCursor: null,
            items: [
              {
                id: 'msg_1',
                source: 'assistant',
                text: 'Here it is',
                ...(op.files && { files: [{ ...server.file }], at: '2026-12-31T12:00:00Z' }),
              },
            ],
          }
        }
        assert.equal(op.kind, 'capy-save-file')
        server.saves.push(op as Save)

        return server.answer(op as Save)
      },
    },
  })

  return server
}

async function mount(element: React.ReactElement) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const flush = () =>
    act(async () => {
      await Bun.sleep(30)
    })

  await act(() => root.render(element))
  await flush()
  await flush()
  const button = (name: string) =>
    [...dom.document.querySelectorAll('button')].find(
      (item) => (item.getAttribute('aria-label') ?? item.textContent) === name,
    )
  const press = async (name: string) => {
    const found = button(name)

    assert(found, `button ${name}`)
    await act(async () => {
      found.click()
    })
    await flush()
  }

  return {
    button,
    press,
    flush,
    text: () => dom.document.body.textContent,
    async close() {
      await act(() => root.unmount())
      queryClient.clear()
      container.remove()
      dom.document.body.innerHTML = ''
    },
  }
}

const history = () =>
  createElement(CapyHistory, { scope: scope(), captain, revision }) as React.ReactElement

test('a server that does not offer files is shown as before and never asked for them', async () => {
  const server = fakeBridge(false)
  const view = await mount(history())

  try {
    assert.match(view.text(), /Here it is/)
    assert.equal(view.button('Save Report.pdf to Drive'), undefined)
    assert(server.histories.every((op) => op.files === undefined))
  } finally {
    await view.close()
  }
})

test('saving confirms once, sends once, and asks again when the file changed', async () => {
  const server = fakeBridge(true)
  const toasts: string[] = []
  const stop = toastManager[' subscribe']((event: { options: unknown }) =>
    toasts.push(JSON.stringify(event.options)),
  )
  const view = await mount(history())

  try {
    await view.press('Save Report.pdf to Drive')
    assert.match(view.text(), /From.*Orchard/)
    assert.match(view.text(), /Versionv1/)
    let refuse!: (error: Error) => void

    server.answer = () =>
      new Promise((_, reject) => {
        refuse = reject
      })
    await act(async () => {
      view.button('Save')!.click()
      view.button('Save')?.click()
    })
    await view.flush()
    assert.equal(server.saves.length, 1)
    assert.match(view.text(), /Saving…/)
    server.file = { ...server.file, name: 'Report final.pdf', size: 3000, version: 'v2' }
    await act(async () => refuse(apiError('capy_file_changed')))
    await view.flush()
    assert.match(view.text(), /This file changed in Capy/)
    assert.match(view.text(), /Report final\.pdf/)
    assert.match(view.text(), /Versionv2/)

    server.answer = () => Promise.reject(apiError('storage_quota_exceeded'))
    await view.press('Save')
    assert.deepEqual(server.saves[1]!.expected, {
      name: 'Report final.pdf',
      size: 3000,
      version: 'v2',
    })
    assert.match(toasts.join(), /There is no room left for this file/)
    assert(view.button('Save'), 'the dialog stays')

    server.answer = () => Promise.resolve({ file: { id: 'drive_1' }, existing: true })
    await view.press('Save')
    assert.match(view.text(), /Already in your Drive/)
    await view.press('Done')
    assert(view.button('Open Report final.pdf in Drive'))
    assert.equal(server.saves.length, 3)
  } finally {
    stop?.()
    await view.close()
  }
})

test('the Drive details offer the conversation only while the Captain is reachable', async () => {
  const file = {
    createdAt: '2026-12-31T12:00:00Z',
    capy: { captainId: captain.id, captainName: 'Orchard', version: 'v1' },
  } as StoredFile

  for (const reachable of [true, false]) {
    fakeBridge(true).reachable = reachable
    const view = await mount(
      createElement(
        CurrentUserContext.Provider,
        { value: { id: 'user' } as never },
        createElement(CapyOrigin, { teamId: scope().teamId, file }),
      ),
    )

    try {
      assert.match(view.text(), /From.*Orchard/)
      assert.match(view.text(), /Versionv1/)
      assert.equal(Boolean(view.button('Open conversation')), reachable)
    } finally {
      await view.close()
    }
  }
})
