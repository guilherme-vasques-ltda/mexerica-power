// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { publishRuntimeStates, useAgentRuntimeStates } from '../../../lib/agentRuntimeStates'
import { markOwnedAgentStream } from '../../../lib/ownedAgentStreams'

import type { PanelCtx } from './ctx'
import type { Tab } from './model'
import type { RuntimeExecution } from '../../../lib/runtimeExecution'

const ran: string[] = []
let finish = (_output: unknown) => {}
const clientTools = { ...(await import('./clientTools')) }

mock.module('./clientTools', () => ({
  ...clientTools,
  executeClientToolWithDeadline: ({ toolCallId }: { toolCallId: string }) => {
    ran.push(toolCallId)

    return new Promise((resolve) => {
      finish = resolve
    })
  },
}))

const asks = (revision: number, waitId: string): RuntimeExecution => ({
  schemaVersion: 2,
  state: 'active',
  epoch: 'e',
  revision,
  requests: [
    {
      waitId,
      kind: 'client-tool',
      clientTool: { toolName: 'port_forward_start', input: {}, streamId: 'stream' },
      createdAt: revision,
    },
  ],
})

// The runtime lists the second request while the first still runs, then says nothing new.
test('a client tool asked for during another one runs when that one ends, without a new state', async () => {
  const dom = new Window()

  Object.assign(dom, { api: { agentAbortClientTools: () => Promise.resolve() } })
  Object.assign(globalThis, {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const { createRoot } = await import('react-dom/client')
  const { useClientToolFlow } = await import('./useClientToolFlow')
  const { useCommittedClientToolDispatch } = await import('./useCommittedClientToolDispatch')

  markOwnedAgentStream('stream')

  function Panel() {
    const [local, setTabs] = useState([
      { id: 'tab', sessionId: 'session', messages: [], streaming: true } as unknown as Tab,
    ])
    const states = useAgentRuntimeStates()
    const tabs = useMemo(
      () => local.map((tab) => ({ ...tab, runtimeState: states.get(tab.sessionId) })),
      [local, states],
    )
    const tabsRef = useRef(tabs)
    const clientToolRunsRef = useRef<PanelCtx['clientToolRunsRef']['current']>(new Map())

    useLayoutEffect(() => {
      tabsRef.current = tabs
    }, [tabs])
    const [ctx] = useState(() => ({ clientToolRunsRef, setTabs, tabsRef }) as unknown as PanelCtx)
    const { executeClientToolsAndContinue } = useClientToolFlow(ctx)

    useCommittedClientToolDispatch({
      clientToolRunsRef,
      executeClientToolsAndContinue,
      setTabs,
      tabs,
    })

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    publishRuntimeStates([['session', asks(1, 'first')]])
    await act(() => root.render(createElement(Panel)))
    assert.deepEqual(ran, ['first'])
    // The first request is gone, so its run is cancelled; the second waits for it to end.
    await act(() => publishRuntimeStates([['session', asks(2, 'second')]]))
    assert.deepEqual(ran, ['first'])
    await act(async () => finish({}))
    assert.deepEqual(ran, ['first', 'second'])
  } finally {
    await act(() => root.unmount())
  }
})
