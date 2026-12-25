// Original code for Mexerica (MEP-1759).
import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, setDefaultTimeout, test } from 'bun:test'
import { createElement } from 'react'

setDefaultTimeout(60_000)

const TEAM = 'team'
const JOB = 'job-session'
const BOT = 'bot-chat'

/** The panel the dock on screen was asked to show, and in which conversation. */
const opened: { view: string; onScreen: string | null; href: string }[] = []
let selected: string | null = null

/**
 * Each kind of view, reduced to what it does with a request: the pane keeps
 * the last one of each mounted while the other is on screen.
 */
function view(sessionId: string, hook: (...args: never[]) => void) {
  const open = (href: string) => {
    opened.push({ view: sessionId, onScreen: selected, href })

    return true
  }

  ;(hook as (id: string, team: string, open: (href: string) => boolean) => void)(
    sessionId,
    TEAM,
    open,
  )
}

async function withDom(run: (container: HTMLElement) => Promise<void>) {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    navigator: dom.navigator,
    CustomEvent: dom.CustomEvent,
    Node: dom.Node,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    MutationObserver: dom.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  try {
    await run(dom.document.body as unknown as HTMLElement)
  } finally {
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

test('a view kept hidden leaves the request for when it is on screen', async () => {
  const { useOpenRequestedArtifact, usePublishSessionArtifacts } =
    await import('../../components/agent/artifacts/useSessionArtifacts')
  const lines = [
    {
      id: 'turn',
      parts: [
        {
          type: 'tool',
          toolName: 'render_artifact',
          toolCallId: 'call-report',
          input: { artifactId: 'report', title: 'Panel', kind: 'markdown', content: 'synthetic' },
        },
      ],
    },
  ] as never[]
  const Stub = ({ sessionId }: { sessionId: string }) => {
    usePublishSessionArtifacts(sessionId, lines)
    view(sessionId, useOpenRequestedArtifact as never)

    return null
  }

  mock.module('../../app/workspace/WorkspaceAgentPane.tsx', () => ({
    WorkspaceAgentPane: () => createElement(Stub, { sessionId: JOB }),
  }))
  mock.module('../../components/channels/ChannelPane.tsx', () => ({
    ChannelPane: () => createElement(Stub, { sessionId: BOT }),
  }))
  mock.module('../../components/channels/useChannel.ts', () => ({
    usePrefetchRecentChannels: () => {},
    refreshChannel: () => {},
    useChannel: () => ({}),
    prefetchChannel: () => {},
  }))
  mock.module('../../app/workspace/WorkspaceBotsStart.tsx', () => ({
    WorkspaceBotsStart: () => null,
  }))

  await withDom(async (container) => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { queryKeys } = await import('../../lib/query/keys')
    const { requestArtifactOpen } = await import('../../lib/sessionArtifacts')
    const { WorkspaceSessionPane } = await import('../../app/workspace/WorkspaceSessionPane')
    // Which kind a session is comes from the app's own cache.
    const { queryClient: client } = await import('../../lib/query/client')

    client.setDefaultOptions({ queries: { retry: false, enabled: false } })

    client.setQueryData(queryKeys.agentSessions(TEAM), [
      { sessionId: JOB, title: 'Job' },
      { sessionId: BOT, title: 'Bot', kind: 'channel' },
    ])
    const root = createRoot(container)
    const show = (sessionId: string) => {
      selected = sessionId

      return act(() =>
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(WorkspaceSessionPane, {
              ws: {
                scope: { teamId: TEAM },
                selectedSessionId: sessionId,
                selectedSessionReadOnly: false,
                mainPageOpen: false,
              } as never,
              user: { id: 'me' } as never,
            }),
          ),
        ),
      )
    }
    const page = `/teams/${TEAM}/artifacts/report`

    await show(JOB)
    await show(BOT)
    // A favorite of the Job's panel, clicked from the Bot chat: asked, then switched to.
    await act(() => requestArtifactOpen(JOB, 'report'))
    assert.deepEqual(opened, [])
    await show(JOB)
    assert.deepEqual(opened, [{ view: JOB, onScreen: JOB, href: page }])

    // And the other way round, with the Bot chat kept hidden behind the Job.
    opened.length = 0
    await act(() => requestArtifactOpen(BOT, 'report'))
    assert.deepEqual(opened, [])
    await show(BOT)
    assert.deepEqual(opened, [{ view: BOT, onScreen: BOT, href: page }])
    await show(JOB)
    await show(BOT)
    assert.equal(opened.length, 1, 'opens a single time')
    await act(() => root.unmount())
    client.clear()
  })
})
