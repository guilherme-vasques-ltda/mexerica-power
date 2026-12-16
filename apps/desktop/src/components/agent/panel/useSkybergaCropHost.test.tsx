// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, StrictMode } from 'react'

import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'
import { HOST_IPC, isPanelRequest } from '../../../../electron/main/mexerica/skyberga/host-wire.ts'
import { createSkybergaPreloadApi } from '../../../../electron/preload-parts/skyberga.ts'

import type { PanelViewCtx } from './ctx'
import type { DispatchTurnCtx } from './dispatchTurn.ts'

test('only the active host accepts a crop for this selection and paused generation through the real preload', async () => {
  const dom = new Window()
  const events = new Set<(event: unknown, value: unknown) => void>()
  const replies: unknown[] = []
  const sent: string[] = []
  const paused = { ...skybergaFixtures.paused_human, pauseReason: 'pointingEnded' }
  const bridge = createSkybergaPreloadApi(
    {
      invoke: async (channel, request) => {
        if (channel !== HOST_IPC) return paused
        replies.push(request)

        return null
      },
      on: (_, listener) => events.add(listener),
      removeListener: (_, listener) => events.delete(listener),
    },
    true,
  )
  const ctx = {
    activeTab: { sessionId: 'chat', id: 'tab' },
    visible: true,
    teamId: 'team',
    showingConversationPage: true,
    uploadingTabsRef: { current: new Set<string>() },
  } as unknown as PanelViewCtx

  Object.assign(dom, { mexericaSkyberga: bridge })
  Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })
  mock.module('./dispatchTurn.ts', () => ({
    runDispatchTurn: (
      { confirmedCrop }: DispatchTurnCtx,
      tab: string,
      text: string,
      paths: string[],
    ) => {
      assert.equal(tab, 'tab')
      assert.equal(text, '')
      assert.deepEqual(paths, [])
      assert.ok(confirmedCrop)
      sent.push(confirmedCrop.part.groupId)
      confirmedCrop.accepted()
    },
  }))
  const { createRoot } = await import('react-dom/client')
  const { useSkybergaCropHost } = await import('./useSkybergaCropHost')

  function Panel() {
    useSkybergaCropHost(ctx)

    return null
  }

  const root = createRoot(document.createElement('div'))
  const groupId = 'a'.repeat(24)
  const send = async (
    type: 'cropCheck' | 'cropReady',
    selectionId: string,
    generation = paused.generation,
  ) => {
    const id = crypto.randomUUID()
    const attachment = type === 'cropReady' ? { groupId, size: 12 } : {}
    const request = { type, id, generation, selectionId, ...attachment }

    for (const receive of events)
      receive({}, { teamId: 'team', conversationId: 'chat', sessionId: paused.sessionId, request })
    await new Promise<void>((resolve) => setImmediate(resolve))

    const ack = replies.shift()

    assert.ok(isPanelRequest(ack) && ack.type === 'cropAck')
    assert.equal(ack.id, id)

    return ack.accepted
  }

  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <Panel />
        </StrictMode>,
      ),
    )
    assert.equal(events.size, 1)
    assert.equal(await send('cropCheck', 'a'), true)
    assert.equal(await send('cropReady', 'a', paused.generation + 1), false)
    assert.equal(await send('cropReady', 'b'), false)
    assert.deepEqual(sent, [])
    assert.equal(await send('cropReady', 'a'), true)
    assert.equal(await send('cropReady', 'a'), false)
    assert.deepEqual(sent, [groupId])
  } finally {
    await act(async () => root.unmount())
    assert.equal(events.size, 0)
    await dom.happyDOM.close()
  }
})
