import { randomUUID } from 'node:crypto'
import { clipboard, powerMonitor } from 'electron'
import { eraseCornerProfile, restoreCornerProfile } from './cookie-profile.ts'
import { webDestination } from './destination.ts'
import { createTemporaryGuest } from './guest.ts'
import { createCornerLease } from './lease.ts'
import { localControl } from './local-controls.ts'
import { inspectCornerPage } from './page-state.ts'
import { createCornerWindow } from './window.ts'
import type {
  CornerBrowserAction,
  CornerBrowserState,
} from '../../../../../shared/mexerica/skyberga-corner.ts'

type Options = {
  document: string
  preload: string
  partition: string
  requestedUrl: string
  owner: AbortSignal
  stoppedText: string
  scope: { account: string; server: string }
  loginSites: Set<string>
}

export async function openCornerSession(options: Options) {
  const start = webDestination(options.requestedUrl)

  if (!start || options.owner.aborted) return null
  const lifetime = new AbortController()
  const owner = AbortSignal.any([options.owner, lifetime.signal])
  const lease = createCornerLease(owner)
  const guest = await createTemporaryGuest(owner)
  const page = guest.view.webContents
  const profile = await restoreCornerProfile(guest.session, options.scope, owner).catch(() => null)

  if (owner.aborted) {
    guest.close()

    return null
  }
  let state: CornerBrowserState = { mode: 'working' }
  let expanded = false
  let host = start.hostname
  let answer: ((yes: boolean) => void) | undefined
  let lastEscape = 0
  let documentGeneration = 0
  let manualDocument: number | undefined
  let manualLoginHost: string | undefined
  let previousResult: CornerBrowserState | undefined
  let saving: ReturnType<typeof setTimeout> | undefined

  function save() {
    clearTimeout(saving)
    if (profile && !owner.aborted) void profile.save().catch(() => undefined)
  }

  function close() {
    clearTimeout(saving)
    guest.session.cookies.off('changed', changed)
    answer?.(false)
    lifetime.abort()
    if (!shell.win.isDestroyed()) shell.win.destroy()
  }

  function show(next: CornerBrowserState = state) {
    if (owner.aborted) return
    state = next
    guest.manual(state.mode === 'manual')
    shell.display({ state, expanded, host, site: host })
  }

  function stop() {
    if (state.mode === 'stopped' || state.mode === 'done') return close()
    lease.stop()
    answer?.(false)
    page.stop()
    show({ mode: 'stopped', result: options.stoppedText, canOpenPage: !page.isDestroyed() })
  }

  function pause() {
    if (state.mode !== 'asking' && state.mode !== 'working') return
    lease.pause()
    answer?.(false)
    show({ mode: 'paused' })
  }

  async function act(action: CornerBrowserAction) {
    switch (action.type) {
      case 'expand':
      case 'shrink':
        expanded = action.type === 'expand'

        return show()
      case 'pause':
        return pause()
      case 'stop':
        return stop()
      case 'close':
        return close()
      case 'take':
      case 'open-page':
        if (
          action.type === 'take' &&
          state.mode !== 'working' &&
          state.mode !== 'login' &&
          state.mode !== 'handoff'
        )
          return
        if (action.type === 'open-page' && state.mode !== 'done' && state.mode !== 'stopped') return
        lease.take()
        answer?.(false)
        expanded = true
        manualDocument = documentGeneration
        manualLoginHost = state.mode === 'login' ? host : undefined
        previousResult = state.mode === 'stopped' || state.mode === 'done' ? state : undefined

        return show({ mode: 'manual' })
      case 'resume':
      case 'return': {
        if (action.type === 'return' && state.mode !== 'manual') return
        if (action.type === 'resume' && state.mode !== 'paused') return
        if (previousResult) {
          const result = previousResult

          previousResult = undefined

          return show(result)
        }
        const returned = await lease.resume(async () => {
          if (owner.aborted || page.isDestroyed()) return false
          if (manualDocument === documentGeneration) return false

          return (await inspectCornerPage(page, () => !owner.aborted, false)).kind === 'ready'
        })

        if (returned) {
          if (manualLoginHost === host) options.loginSites.add(host)
          manualLoginHost = undefined
          manualDocument = undefined
          show({ mode: 'working' })
        }

        return
      }
      case 'answer':
        if (state.mode === 'asking' && state.question.id === action.id) answer?.(action.yes)

        return
      case 'copy':
        if (state.mode === 'done') await clipboard.writeText(state.result)
    }
  }

  const shell = createCornerWindow(
    options.document,
    options.preload,
    guest.view,
    close,
    act,
    options.partition,
  )

  function changed() {
    clearTimeout(saving)
    saving = setTimeout(save, 100)
  }

  guest.session.cookies.on('changed', changed)

  function intercept(event: Electron.Event, input: Electron.Input) {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return
    if ((input.meta || input.control) && input.key.toLowerCase() === 'w') {
      event.preventDefault()
      close()
    } else if (input.key === 'Escape') {
      const now = Date.now()

      if (now - lastEscape < 700) {
        event.preventDefault()
        if (state.mode === 'manual') close()
        else pause()
      }
      lastEscape = now
    }
  }

  if (owner.aborted) {
    close()

    return null
  }
  owner.addEventListener('abort', close, { once: true })
  shell.win.webContents.on('before-input-event', intercept)
  page.on('before-input-event', intercept)
  powerMonitor.on('lock-screen', close)
  powerMonitor.on('suspend', close)
  shell.win.once('closed', () => {
    powerMonitor.off('lock-screen', close)
    powerMonitor.off('suspend', close)
  })
  page.on('did-start-navigation', () => {
    lease.changePage()
    answer?.(false)
  })
  page.on('did-navigate', (_event, url) => {
    documentGeneration++
    host = webDestination(url)?.hostname ?? ''
    show()
  })
  if (!(await shell.ready()) || owner.aborted) {
    close()

    return null
  }
  show()
  if (!(await guest.open(start.href))) {
    stop()

    return null
  }
  const initial = lease.grant()

  if (
    initial &&
    (await inspectCornerPage(page, initial.current, false)).kind === 'credential' &&
    initial.current()
  ) {
    lease.pause()
    show({ mode: 'login', again: options.loginSites.has(host) })
  }

  return {
    close,
    closed: owner,
    handoff() {
      if (state.mode !== 'working' && state.mode !== 'paused') return
      lease.pause()
      show({ mode: 'handoff' })
    },
    async control(command: Parameters<typeof localControl>[1]) {
      const grant = lease.grant()

      return grant ? localControl(page, command, grant.current) : false
    },
    async clear() {
      close()
      await eraseCornerProfile(options.scope, guest.session)
    },
    pause,
    stop,
    grant: () => lease.grant(),
    async read() {
      const grant = lease.grant()

      if (!grant) return null
      const result = await inspectCornerPage(page, grant.current, true)

      if (!grant.current()) return null
      if (result.kind === 'credential') {
        lease.pause()
        show({ mode: 'login', again: options.loginSites.has(host) })

        return null
      }

      return result.kind === 'ready' ? result.lines : null
    },
    ask(title: string, timeout: string, signal: AbortSignal) {
      if (state.mode !== 'working' || owner.aborted || signal.aborted) return Promise.resolve(false)
      const id = randomUUID()

      return new Promise<boolean>((resolve) => {
        const cancel = () => finish(false)
        const timer = setTimeout(cancel, 60_000)
        const finish = (yes: boolean) => {
          if (answer !== finish) return
          answer = undefined
          clearTimeout(timer)
          signal.removeEventListener('abort', cancel)
          if (state.mode === 'asking') show({ mode: 'working' })
          resolve(yes && !owner.aborted && !signal.aborted)
        }

        answer = finish
        signal.addEventListener('abort', cancel, { once: true })
        show({ mode: 'asking', question: { id, title, timeout } })
      })
    },
    done(result: string) {
      if (state.mode !== 'working') return
      lease.stop()
      show({ mode: 'done', result, canOpenPage: true })
    },
  }
}
