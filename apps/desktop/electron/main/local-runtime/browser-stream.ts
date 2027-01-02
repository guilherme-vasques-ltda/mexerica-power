// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { skybergaLocked } from '../mexerica/skyberga/entry.ts'

import { failed } from './cua-host.ts'
import { fitFrame } from './cua-stream.ts'
import { LocalStream } from './local-stream.ts'

import type { BrowserStep } from '../../mexerica/browser-actions/steps.ts'
import type { CuaToolResult } from './cua-host.ts'

export type BrowserCall = {
  action:
    | 'status'
    | 'look'
    | 'act'
    | 'verify'
    | 'handoff'
    | 'stop'
    | 'tabs'
    | 'open'
    | 'dock'
    | 'focus'
    | 'close'
    | 'dock_open'
    | 'fetch'
    | 'navigate'
    | 'eval'
    | 'screenshot'
    | 'show'
    | 'record_start'
    | 'record_stop'
    | 'end_turn'
  team: string
  /** Resolved server-side. A page or tool argument cannot choose a Bot identity. */
  botId?: string
  turn?: string
  operationId?: string
  signal?: AbortSignal
  revision?: string
  since?: string
  expected?: string
  steps?: BrowserStep[]
  /** The conversation calling; it sees and drives only the tabs it opened. */
  session: string
  /** For `open`: the chat that woke the turn, a Bot's chat, whose dock takes the tab. */
  dock?: string
  tab?: number
  /** A dock tab's workspace id, for `focus` and `close` from the iPhone's Dock panel. */
  dockTab?: string
  /** For `dock_open`: an app path, as New Tab and dock history name pages, or a workspace page key. */
  href?: string
  page?: string
  /** For `fetch`: a request of the phone's page, its body in base64. */
  method?: string
  headers?: Record<string, string>
  body?: string
  url?: string
  script?: string
  /** For `record_start`: also record what the tab shows as a WebM (browser-video.ts). */
  video?: boolean
}

/**
 * One `local_browser` call on the device tunnel, in the `local_cua` frame
 * shape: the backend sends `{t:'call'}`, the result closes the stream.
 */
export class LocalBrowserStream extends LocalStream {
  private started = false
  private readonly abort = new AbortController()
  private readonly run: (call: BrowserCall) => Promise<CuaToolResult>

  constructor(run: (call: BrowserCall) => Promise<CuaToolResult>) {
    super()
    this.run = run
  }

  get browserSignal() {
    return this.abort.signal
  }

  protected override release() {
    this.abort.abort()
  }

  send(data: string): void {
    if (this.readyState !== 1 || this.started) return
    let message: { t?: string; structuredTab?: number } & BrowserCall

    try {
      message = JSON.parse(data) as typeof message
    } catch {
      return
    }
    if (message.t !== 'call') return
    this.started = true
    // Older apps treat an unknown action with a tab id as a screenshot.
    if (message.structuredTab !== undefined) message.tab = message.structuredTab
    message.signal = this.abort.signal
    void (
      skybergaLocked()
        ? Promise.resolve(failed('Device reserved for assisted use.'))
        : this.run(message)
    )
      .catch((error: unknown) => failed(error instanceof Error ? error.message : String(error)))
      .then((result) => {
        if (this.readyState !== 1) return
        this.emit('message', { data: JSON.stringify({ t: 'result', result: fitFrame(result) }) })
        this.close()
      })
  }
}
