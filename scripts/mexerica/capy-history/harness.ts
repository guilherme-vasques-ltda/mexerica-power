// The desktop's own React, TanStack Query and query client under happy-dom, on a virtual clock.

import { pathToFileURL } from 'node:url'

const appFile = new URL(
  '../../../apps/desktop/src/mexerica/bot-bridge/personal-capy-queries.ts',
  import.meta.url,
)
const desktop = (name: string) => import(pathToFileURL(Bun.resolveSync(name, appFile)).href)

export async function installDesktop() {
  // The window must exist before TanStack Query loads: without one it decides it is on a
  // server and never schedules a poll.
  const { Window } = (await desktop('happy-dom')) as {
    Window: new () => {
      document: Document
      localStorage: { setItem: (key: string, value: string) => void }
      dispatchEvent: (event: unknown) => boolean
      Event: new (type: string) => unknown
    }
  }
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

  type Timer = { id: number; at: number; every?: number; fn: () => void }
  const timers: Timer[] = []
  let now = 0
  let next = 1
  const add = (fn: () => void, delay = 0, repeat = false) => {
    const id = next++

    timers.push({ id, at: now + delay, fn, ...(repeat ? { every: delay } : {}) })

    return id
  }
  const remove = (id: unknown) => {
    const index = timers.findIndex((timer) => timer.id === id)

    if (index >= 0) timers.splice(index, 1)
  }
  const reactQuery = (await desktop(
    '@tanstack/react-query',
  )) as typeof import('../../../apps/desktop/node_modules/@tanstack/react-query')

  reactQuery.timeoutManager.setTimeoutProvider({
    setTimeout: (callback: () => void, delay?: number) => add(callback, delay),
    clearTimeout: remove,
    setInterval: (callback: () => void, delay?: number) => add(callback, delay, true),
    clearInterval: remove,
  })

  const react = (await desktop('react')) as typeof import('react')
  const reactDom = (await desktop('react-dom/client')) as typeof import('react-dom/client')
  const queries =
    await import('../../../apps/desktop/src/mexerica/bot-bridge/personal-capy-queries.ts')
  const session =
    await import('../../../apps/desktop/src/mexerica/bot-bridge/personal-capy-session.ts')
  const { queryClient } = await import('../../../apps/desktop/src/lib/query/client.ts')

  // The app reads the clock through Date.now, so it follows the simulated time too. It never goes
  // back between scenarios.
  let epoch = 1_700_000_000_000

  Date.now = () => epoch + now

  async function settle() {
    for (let i = 0; i < 12; i++) {
      await react.act(async () => {
        await new Promise((done) => setTimeout(done, 0))
      })
    }
  }

  async function advance(ms: number) {
    const until = now + ms

    for (;;) {
      const due = timers
        .filter((timer) => timer.at <= until)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0]

      if (!due) break
      now = due.at
      if (due.every === undefined) remove(due.id)
      else due.at += due.every
      await react.act(() => {
        due.fn()
      })
      await settle()
    }
    now = until
  }

  return {
    dom,
    react,
    reactDom,
    QueryClientProvider: reactQuery.QueryClientProvider,
    useCapy: queries.useCapy,
    queryClient,
    connectionVersion: session.capyConnectionState().version,
    settle,
    advance,
    /** Holds a reply for that much simulated time. */
    wait: (ms: number) => new Promise<void>((done) => add(done, ms)),
    reset: () => {
      epoch += now + 3_600_000
      timers.length = 0
      now = 0
    },
    now: () => now,
  }
}
