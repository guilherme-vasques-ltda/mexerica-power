// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { MexericaClient } from '../api/mexerica-client'
import type {
  BackgroundMode,
  DriverMode,
  ExtensionCall,
  ExtensionCallResult,
} from '../shared/protocol'

export type BridgeStatus = 'disconnected' | 'connecting' | 'connected'

export type PanelBridgeCallbacks = {
  onCall: (call: ExtensionCall) => void
  onCancel: (callId: string) => void
  onStatus: (status: BridgeStatus) => void
}

type ChromeLinkMeta = {
  teamId: string
  sessionId?: string
  tabId?: number
  driverMode: DriverMode
  backgroundMode: BackgroundMode
  pageUrl?: string
  pageTitle?: string
}

/** Keeps the tab's Side Panel registered with `/mexerica-chrome` and streams incoming tool calls. */
export class ExtensionServerBridge {
  readonly linkId: string
  private client: MexericaClient | null = null
  private abort: AbortController | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private meta: ChromeLinkMeta | null = null
  /** Who asked for each call: its result goes back there, also after another session starts. */
  private readonly callers = new Map<string, MexericaClient>()

  private readonly callbacks: PanelBridgeCallbacks

  constructor(linkId: string, callbacks: PanelBridgeCallbacks) {
    this.linkId = linkId
    this.callbacks = callbacks
  }

  start(client: MexericaClient, meta: ChromeLinkMeta): void {
    const clientChanged = this.client !== client

    this.client = client
    this.meta = meta
    if (this.running) {
      if (clientChanged) {
        this.abort?.abort()
      } else {
        void this.syncMeta()
      }

      return
    }
    this.running = true
    void this.loop()
  }

  async syncMeta(patch?: Partial<ChromeLinkMeta>): Promise<void> {
    if (!this.client || !this.meta) return
    if (patch) this.meta = { ...this.meta, ...patch }
    await this.client
      .registerChromeLink({
        linkId: this.linkId,
        ...this.meta,
        extensionVersion: chrome.runtime.getManifest().version,
      })
      .catch(() => {})
  }

  /**
   * Submits a tool call result back to `/mexerica-chrome`. If delivery fails (e.g. HTTP 413
   * or oversized payload), immediately sends a compact error result so the hub never hangs.
   */
  async reply(callId: string, result: ExtensionCallResult): Promise<void> {
    const caller = this.callers.get(callId) ?? this.client

    this.callers.delete(callId)
    if (!caller) return
    try {
      await caller.sendChromeCallResult(this.linkId, callId, result)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)

      await caller
        .sendChromeCallResult(this.linkId, callId, {
          ok: false,
          error: `Extension failed to deliver result (${msg}).`,
        })
        .catch(() => {})
    }
  }

  /** Whether a send may go out, once its countdown ended. Without an answer it does not. */
  async countdown(callId: string, sends: { what: string; to: string }): Promise<boolean> {
    const caller = this.callers.get(callId) ?? this.client

    return (
      (await caller?.countDownChromeCall(this.linkId, callId, sends).catch(() => false)) === true
    )
  }

  stop(): void {
    this.running = false
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.abort?.abort()
    this.abort = null
    this.callbacks.onStatus('disconnected')
    if (this.client) void this.client.unregisterChromeLink(this.linkId)
    this.client = null
  }

  private async loop(): Promise<void> {
    let backoffMs = 1500

    while (this.running && this.client && this.meta) {
      const controller = new AbortController()
      const client = this.client

      this.abort = controller
      this.callbacks.onStatus('connecting')
      try {
        await client.registerChromeLink({
          linkId: this.linkId,
          ...this.meta,
          extensionVersion: chrome.runtime.getManifest().version,
        })
        await client.openChromeLinkEvents(
          this.linkId,
          {
            onConnected: () => {
              backoffMs = 1500
              if (this.running) this.callbacks.onStatus('connected')
            },
            onCall: (call) => {
              this.callers.set(call.callId, client)
              this.callbacks.onCall(call)
            },
            onCancel: this.callbacks.onCancel,
            onServerError: () => {
              this.callbacks.onStatus('disconnected')
            },
          },
          controller.signal,
        )
      } catch {
        // Reconnect with bounded backoff while panel remains open.
      }
      // Stopped, or started again by another loop meanwhile.
      if (this.abort !== controller) return
      this.callbacks.onStatus(this.running ? 'connecting' : 'disconnected')
      if (!this.running) break
      await new Promise<void>((resolve) => {
        this.reconnectTimer = setTimeout(resolve, backoffMs)
      })
      backoffMs = Math.min(15_000, backoffMs * 2)
    }
  }
}
