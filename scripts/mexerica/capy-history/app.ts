// Counts the history reads the real useCapy makes: polling, focus changes and a hidden window.

import { readPersonalCapy } from '../../../apps/backend/src/mexerica/bot-bridge/personal-capy.ts'

import { CAPTAIN_ID, KEY, PROJECT_ID, REVISION } from './data.ts'
import { installDesktop } from './harness.ts'
import { transport } from './server.ts'

const POLL_WINDOW_MS = 600_000
const FOCUS_CHANGES = 10
const FOCUS_GAP_MS = 200

export async function measureApp() {
  const ui = await installDesktop()
  let reads = 0
  let inFlight = 0
  let providerCalls = 0

  Object.assign(ui.dom, {
    api: {
      mexericaBotBridge: async (_team: string, op: { kind: string }) => {
        if (op.kind !== 'capy-history') throw new Error(`unexpected operation ${op.kind}`)
        const sim = transport('long', reads)

        reads += 1
        inFlight += 1
        const result = await readPersonalCapy(
          op as Parameters<typeof readPersonalCapy>[0],
          async () => ({ revision: REVISION, open: () => KEY }),
          sim.get,
          sim.send,
        )

        providerCalls += sim.calls.length
        await ui.wait(sim.elapsed())
        inFlight -= 1

        return result
      },
    },
  })

  const { createElement } = ui.react
  const Reader = ({ teamId }: { teamId: string }) => {
    ui.useCapy(
      { teamId, userId: 'person', epoch: 1, connectionVersion: ui.connectionVersion },
      { kind: 'capy-history', captain: CAPTAIN_ID, projectId: PROJECT_ID, revision: REVISION },
    )

    return null
  }
  const drain = async () => {
    await ui.settle()
    const limit = ui.now() + 60_000

    for (;;) {
      if (inFlight === 0) break
      if (ui.now() > limit) throw new Error('a history read never settled')
      await ui.advance(50)
      await ui.settle()
    }
  }
  const focus = async () => {
    ui.dom.dispatchEvent(new ui.dom.Event('focus'))
    await ui.settle()
  }
  const counted = () => ({ reads, providerCalls })
  const since = (start: ReturnType<typeof counted>) => ({
    reads: reads - start.reads,
    providerCalls: providerCalls - start.providerCalls,
  })

  async function scenario<T>(windows: number, run: () => Promise<T>) {
    reads = 0
    providerCalls = 0
    ui.queryClient.clear()
    ui.reset()
    const container = ui.dom.document.createElement('div')

    ui.dom.document.body.append(container)
    const root = ui.reactDom.createRoot(container)

    await ui.react.act(() => {
      root.render(
        createElement(
          ui.QueryClientProvider,
          { client: ui.queryClient },
          Array.from({ length: windows }, (_, index) =>
            createElement(Reader, { key: index, teamId: `window-${String(index)}` }),
          ),
        ),
      )
    })
    await drain()
    if (reads !== windows) throw new Error(`expected one first read per window, got ${reads}`)
    const result = await run()

    await ui.react.act(() => root.unmount())
    ui.queryClient.clear()
    container.remove()

    return result
  }

  const polling = (windows: number) =>
    scenario(windows, async () => {
      const start = counted()

      await ui.advance(60_000)
      const firstMinute = since(start)

      await ui.advance(POLL_WINDOW_MS - 60_000)
      const total = since(start)

      await drain()
      if (total.reads === 0) throw new Error('dead harness: polling produced no read')
      const minutes = POLL_WINDOW_MS / 60_000

      return {
        windows,
        firstMinute,
        tenMinutes: total,
        readsPerMinute: total.reads / minutes,
        providerCallsPerMinute: total.providerCalls / minutes,
      }
    })
  const focusing = (waitForEach: boolean) =>
    scenario(1, async () => {
      const start = counted()
      const from = ui.now()
      let merged = 0

      for (let i = 0; i < FOCUS_CHANGES; i++) {
        const before = reads

        await focus()
        if (reads === before) {
          if (inFlight === 0) throw new Error('dead harness: a focus change produced no read')
          merged += 1
        }
        if (waitForEach) await drain()
        else await ui.advance(FOCUS_GAP_MS)
      }
      await drain()
      const sent = since(start)

      if (sent.reads === 0) throw new Error('dead harness: focus produced no read')
      if (ui.now() - from >= 15_000) throw new Error('a poll could fall inside the focus run')

      return { changes: FOCUS_CHANGES, sent: sent.reads, merged, ...sent }
    })

  const oneWindow = await polling(1)
  const twoWindows = await polling(2)
  const quickFocus = await focusing(false)
  const spacedFocus = await focusing(true)
  const hiddenWindow = await scenario(1, async () => {
    Object.defineProperty(ui.dom.document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    })
    ui.dom.document.dispatchEvent(new ui.dom.Event('visibilitychange') as Event)
    await ui.settle()
    const start = counted()

    await ui.advance(POLL_WINDOW_MS)

    return { minutes: POLL_WINDOW_MS / 60_000, ...since(start) }
  })

  return {
    history: 'long',
    focusGapMs: FOCUS_GAP_MS,
    oneWindow,
    twoWindows,
    quickFocus,
    spacedFocus,
    hiddenWindow,
  }
}
