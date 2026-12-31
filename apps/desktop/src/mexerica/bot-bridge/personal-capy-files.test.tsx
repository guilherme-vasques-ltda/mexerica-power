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
Object.defineProperty(globalThis, 'CustomEvent', { configurable: true, value: dom.CustomEvent })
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
const { trackCapyRead } = await import('./personal-capy-health')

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
const apiError = (code: string, details?: unknown) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'Refused', details })}`)

type Save = Extract<BridgeOp, { kind: 'capy-save-file' }>
const stored = {
  id: 'drive_1',
  folder: '',
  name: 'Report.pdf',
  size: 2000,
  contentType: 'application/pdf',
  state: 'ready',
  origin: 'capy',
  createdAt: '2026-12-31T12:00:00Z',
  updatedAt: '2026-12-31T12:00:00Z',
}

function fakeBridge(offer: boolean) {
  const server = {
    file: {
      id: 'file_1',
      name: 'Report.pdf',
      size: 2000,
      type: 'application/pdf',
      version: 'v1',
      mark: 'b'.repeat(64),
    },
    older: null as string | null,
    /** What reading the conversation fails with. */
    lost: null as Error | null,
    /** What the Drive answers about a saved copy; null is no answer at all. */
    copy: { ok: true, value: {} } as object | null,
    /** Holds the answer about a saved copy back. */
    slow: undefined as Promise<void> | undefined,
    reachable: true,
    answer: (_op: Save): Promise<unknown> =>
      Promise.resolve({ file: { id: 'drive_1' }, existing: false }),
    saves: [] as Save[],
    histories: [] as { files?: true; before?: string }[],
  }

  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaDrive: async (_team: string, op: { kind: string; folder?: string }) => {
        if (op.kind === 'capabilities')
          return { ok: true, value: { botStorageDocuments: true, driveFolders: true } }
        if (op.kind === 'fileInfo') {
          await server.slow
          if (!server.copy) throw new Error('offline')

          return server.copy
        }
        if (op.kind !== 'files') return { ok: true, value: [] }

        return {
          ok: true,
          value: { files: [], folders: op.folder ? [] : ['Received'], canWrite: true },
        }
      },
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
          if (server.lost) throw server.lost

          return {
            captain,
            cursor: null,
            beforeCursor: op.before ? null : server.older,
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

const history = (change: Partial<ReturnType<typeof scope>> = {}) =>
  createElement(CapyHistory, {
    scope: { ...scope(), ...change },
    captain,
    revision,
  }) as React.ReactElement

async function saveOnce(view: Awaited<ReturnType<typeof mount>>) {
  await view.press('Save Report.pdf to Drive')
  await view.press('Save')
  await view.press('Done')
}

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
    let reply!: (value: unknown) => void

    server.answer = () =>
      new Promise((resolve) => {
        reply = resolve
      })
    await act(async () => {
      view.button('Save')!.click()
      view.button('Save')?.click()
    })
    await view.flush()
    assert.equal(server.saves.length, 1)
    assert.match(view.text(), /Saving…/)
    server.file = { ...server.file, name: 'Report final.pdf', size: 3000, version: 'v2' }
    const reads = server.histories.length

    await act(async () => reply({ changed: { ...server.file } }))
    await view.flush()
    assert.match(view.text(), /This file changed in Capy/)
    assert.match(view.text(), /Report final\.pdf/)
    assert.match(view.text(), /Versionv2/)
    assert(server.histories.length > reads, 'the rows are read again')

    server.answer = () => Promise.reject(apiError('storage_quota_exceeded'))
    await view.press('Save')
    assert.deepEqual(server.saves[1]!.expected, {
      name: 'Report final.pdf',
      size: 3000,
      version: 'v2',
      mark: 'b'.repeat(64),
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

test('a saved copy opens only while the Drive still has it', async () => {
  const gone = [
    { ok: true, value: { ...stored, trashedAt: '2026-12-31T13:00:00Z' } },
    { ok: false, status: 404, message: 'Not found' },
  ]
  const there = [{ ok: true, value: stored }, { ok: false, status: 503, message: 'Down' }, null]
  const opened: unknown[] = []
  const listen = (event: unknown) => opened.push((event as CustomEvent).detail)

  dom.addEventListener('nuphos:open-in-app', listen as never)
  try {
    for (const [index, copy] of [...gone, ...there].entries()) {
      const server = fakeBridge(true)
      const view = await mount(history({ userId: `opener-${index}` }))

      try {
        await saveOnce(view)
        server.copy = copy
        opened.length = 0
        await view.press('Open Report.pdf in Drive')
        const forgotten = index < gone.length

        assert.equal(opened.length, forgotten ? 0 : 1, `copy ${index}`)
        assert.equal(Boolean(view.button('Save')), forgotten, `dialog ${index}`)
        assert.equal(Boolean(view.button('Save Report.pdf to Drive')), forgotten, `row ${index}`)
      } finally {
        await view.close()
      }
    }
  } finally {
    dom.removeEventListener('nuphos:open-in-app', listen as never)
  }
})

test('the dialog cannot be closed while it saves', async () => {
  const server = fakeBridge(true)
  const view = await mount(history({ userId: 'closer' }))

  try {
    server.answer = () => new Promise(() => {})
    await view.press('Save Report.pdf to Drive')
    await view.press('Save')
    assert.equal(view.button('Cancel')!.disabled, true)
    await act(async () => {
      dom.document.activeElement?.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
      view.button('Close')?.click()
    })
    await view.flush()
    assert.match(view.text(), /Saving…/)
  } finally {
    await view.close()
  }
})

test('the chosen folder and the page on screen are what is sent', async () => {
  const server = fakeBridge(true)

  server.older = 'cursor_page_two'
  const view = await mount(history({ userId: 'chooser' }))

  try {
    await view.press('Load older messages')
    await view.press('Save Report.pdf to Drive')
    await view.press('Choose folder')
    const row = [...dom.document.querySelectorAll('button, [role="button"], [role="row"]')].find(
      (item) => item.textContent?.trim().startsWith('Received'),
    ) as unknown as HTMLElement

    assert(row, 'the folder is listed')
    await act(async () => row.click())
    await view.flush()
    await view.press('Use this folder')
    await view.press('Save')
    assert.equal(server.saves[0]!.folder, 'Received')
    assert.equal(server.saves[0]!.before, 'cursor_page_two')
  } finally {
    await view.close()
  }
})

test('what one account saved in one team is not offered as saved to another', async () => {
  fakeBridge(true)
  const first = await mount(history({ userId: 'keeper' }))

  await saveOnce(first)
  assert(first.button('Open Report.pdf in Drive'))
  await first.close()
  for (const other of [{ userId: 'someone' }, { userId: 'keeper', teamId: '1'.repeat(24) }]) {
    fakeBridge(true)
    const view = await mount(history(other))

    try {
      assert(view.button('Save Report.pdf to Drive'), JSON.stringify(other))
    } finally {
      await view.close()
    }
  }
})

const lostAccess = (reason: string) => apiError('agent_unauthorized', { reason })

test('a refused key closes the dialog and saves nothing new, while a saved copy opens', async () => {
  const server = fakeBridge(true)
  const who = { userId: 'refused' }
  const view = await mount(history(who))

  try {
    const refuse = async () => {
      await act(async () => {
        trackCapyRead({ ...scope(), ...who }, { kind: 'capy-captains' }).failed(
          lostAccess('key_refused'),
        )
      })
      await view.flush()
    }

    await view.press('Save Report.pdf to Drive')
    await refuse()
    assert.equal(view.button('Save'), undefined, 'the dialog closed')
    assert.equal(view.button('Save Report.pdf to Drive')!.disabled, true)
    await act(async () => {
      trackCapyRead({ ...scope(), ...who }, { kind: 'capy-captains' }).succeeded({})
    })
    await view.flush()
    assert.equal(view.button('Save'), undefined, 'it stays closed')
    await saveOnce(view)
    await refuse()
    assert.equal(view.button('Open Report.pdf in Drive')!.disabled, false)
    assert.equal(server.saves.length, 1)
  } finally {
    await view.close()
  }
})

test('a conversation that can no longer be read takes its files and dialog with it', async () => {
  const server = fakeBridge(true)
  const view = await mount(history({ userId: 'gone' }))

  try {
    await view.press('Save Report.pdf to Drive')
    server.lost = lostAccess('captain_gone')
    await view.press('Refresh')
    assert.equal(view.button('Save'), undefined)
    assert.equal(view.button('Save Report.pdf to Drive'), undefined)
    assert.doesNotMatch(view.text(), /Report\.pdf/)
  } finally {
    await view.close()
  }
})

test('a slow check says it is opening, and opens nothing once the screen is gone', async () => {
  const opened: unknown[] = []
  const listen = (event: unknown) => opened.push((event as CustomEvent).detail)

  dom.addEventListener('nuphos:open-in-app', listen as never)
  try {
    for (const leave of [false, true]) {
      const server = fakeBridge(true)
      const view = await mount(history({ userId: `waiter-${leave}` }))
      let answer!: () => void

      await saveOnce(view)
      server.slow = new Promise((resolve) => {
        answer = resolve
      })
      server.copy = { ok: true, value: stored }
      opened.length = 0
      await view.press('Open Report.pdf in Drive')
      await act(() => Bun.sleep(350))
      assert.match(view.text(), /Opening…/)
      if (leave) await view.close()
      await act(async () => answer())
      await view.flush()
      assert.equal(opened.length, leave ? 0 : 1)
      if (!leave) {
        assert.doesNotMatch(view.text(), /Opening…/)
        await view.close()
      }
    }
  } finally {
    dom.removeEventListener('nuphos:open-in-app', listen as never)
  }
})
