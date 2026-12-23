// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redactSecretsInText, sanitizeHeaders } from '../shared/sensitive'

export type ConsoleEntry = {
  at: number
  level: string
  text: string
}

export type NetworkEntry = {
  id: string
  at: number
  method: string
  url: string
  type: string
  status: number | null
  mime?: string
  failed?: string
  headers?: Record<string, string>
  body?: string
}

type TabWatchState = {
  since: number
  inflight: Map<string, { frameId: string; loaderId: string }>
  lastActivity: number
  console: ConsoleEntry[]
  requests: NetworkEntry[]
  byId: Map<string, NetworkEntry>
}

const MAX_CONSOLE = 120
const MAX_REQUESTS = 180
export const DATA_RESOURCE_TYPES = new Set(['Fetch', 'XHR', 'Document'])

export class NetworkDevtoolsTracker {
  private readonly tabs = new Map<number, TabWatchState>()

  ensure(tabId: number, now = Date.now()): TabWatchState {
    let state = this.tabs.get(tabId)

    if (!state) {
      state = {
        since: now,
        inflight: new Map(),
        lastActivity: now,
        console: [],
        requests: [],
        byId: new Map(),
      }
      this.tabs.set(tabId, state)
    }

    return state
  }

  forget(tabId: number): void {
    this.tabs.delete(tabId)
  }

  onCdpEvent(
    tabId: number,
    method: string,
    params: Record<string, unknown> | undefined,
    now = Date.now(),
  ): void {
    if (!params) return
    const state = this.ensure(tabId, now)

    if (method === 'Network.requestWillBeSent') {
      const requestId = String(params.requestId ?? '')
      const req = params.request as
        { url?: string; method?: string; headers?: Record<string, string> } | undefined

      if (!requestId || !req?.url) return
      state.inflight.set(requestId, {
        frameId: String(params.frameId ?? ''),
        loaderId: String(params.loaderId ?? ''),
      })
      state.lastActivity = now
      const entry: NetworkEntry = {
        id: requestId,
        at: now,
        method: String(req.method ?? 'GET'),
        url: req.url.slice(0, 1000),
        type: String(params.type ?? 'Other'),
        status: null,
        headers: sanitizeHeaders(req.headers),
      }

      state.byId.set(requestId, entry)
      state.requests.push(entry)
      if (state.requests.length > MAX_REQUESTS) {
        const dropped = state.requests.shift()

        if (dropped) state.byId.delete(dropped.id)
      }

      return
    }

    if (method === 'Network.responseReceived') {
      const requestId = String(params.requestId ?? '')
      const res = params.response as { status?: number; mimeType?: string } | undefined
      const entry = state.byId.get(requestId)

      if (entry && res) {
        entry.status = typeof res.status === 'number' ? res.status : null
        entry.mime = typeof res.mimeType === 'string' ? res.mimeType : undefined
      }
      state.lastActivity = now

      return
    }

    if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      const requestId = String(params.requestId ?? '')

      state.inflight.delete(requestId)
      state.lastActivity = now
      const entry = state.byId.get(requestId)

      if (entry && method === 'Network.loadingFailed') {
        entry.failed = String(params.errorText ?? 'failed')
      }

      return
    }

    // Chrome sends no end event for the requests of a frame that moved to another process or of a
    // page the tab left, so they would count as in flight for as long as the tab is watched.
    if (method === 'Page.frameDetached') {
      this.dropInflight(state, now, (request) => request.frameId === params.frameId)

      return
    }

    if (method === 'Page.frameNavigated') {
      const frame = params.frame as { id?: string; loaderId?: string } | undefined

      this.dropInflight(
        state,
        now,
        (request) => request.frameId === frame?.id && request.loaderId !== frame.loaderId,
      )

      return
    }

    if (method === 'Runtime.consoleAPICalled') {
      const args = Array.isArray(params.args) ? params.args : []
      const text = args
        .map((a) => {
          const obj = a as { value?: unknown; description?: string }

          return obj.value !== undefined ? String(obj.value) : (obj.description ?? '')
        })
        .join(' ')

      this.pushConsole(state, now, String(params.type ?? 'log'), text)

      return
    }

    if (method === 'Log.entryAdded') {
      const entry = params.entry as { level?: string; text?: string } | undefined

      if (entry?.text) {
        this.pushConsole(state, now, String(entry.level ?? 'info'), entry.text)
      }
    }
  }

  private dropInflight(
    state: TabWatchState,
    now: number,
    gone: (request: { frameId: string; loaderId: string }) => boolean,
  ): void {
    for (const [requestId, request] of state.inflight) {
      if (!gone(request)) continue
      state.inflight.delete(requestId)
      state.lastActivity = now
    }
  }

  private pushConsole(state: TabWatchState, at: number, level: string, rawText: string): void {
    state.console.push({ at, level, text: redactSecretsInText(rawText, 1200) })
    if (state.console.length > MAX_CONSOLE) state.console.shift()
  }

  setBody(tabId: number, requestId: string, body: string): void {
    const entry = this.tabs.get(tabId)?.byId.get(requestId)

    if (entry) entry.body = redactSecretsInText(body, 4000)
  }

  isQuiet(tabId: number, quietMs = 450, now = Date.now()): boolean {
    const state = this.tabs.get(tabId)

    if (!state) return true

    return state.inflight.size === 0 && now - state.lastActivity >= quietMs
  }

  read(
    tabId: number,
    filter?: string,
  ): {
    since: number
    console: ConsoleEntry[]
    requests: NetworkEntry[]
  } {
    const state = this.ensure(tabId)
    const needle = filter?.trim().toLowerCase()

    return {
      since: state.since,
      console: needle
        ? state.console.filter((c) => c.text.toLowerCase().includes(needle))
        : [...state.console],
      requests: needle
        ? state.requests.filter((r) => r.url.toLowerCase().includes(needle))
        : [...state.requests],
    }
  }
}
