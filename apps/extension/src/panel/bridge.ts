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

/** Keeps the tab's Side Panel registered with `/mexerica-chrome` and streams incoming tool calls. */
export class ExtensionServerBridge {
  readonly linkId: string
  private client: MexericaClient | null = null
  private abort: AbortController | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private meta: {
    teamId: string
    sessionId?: string
    tabId?: number
    driverMode: DriverMode
    backgroundMode: BackgroundMode
    pageUrl?: string
    pageTitle?: string
  } | null = null

  private readonly callbacks: PanelBridgeCallbacks

  constructor(linkId: string, callbacks: PanelBridgeCallbacks) {
    this.linkId = linkId
    this.callbacks = callbacks
  }

  start(
    client: MexericaClient,
    meta: {
      teamId: string
      sessionId?: string
      tabId?: number
      driverMode: DriverMode
      backgroundMode: BackgroundMode
      pageUrl?: string
      pageTitle?: string
    },
  ): void {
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

  async syncMeta(
    patch?: Partial<{
      teamId: string
      sessionId?: string
      tabId?: number
      driverMode: DriverMode
      backgroundMode: BackgroundMode
      pageUrl?: string
      pageTitle?: string
    }>,
  ): Promise<void> {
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
    if (!this.client) return
    try {
      await this.client.sendChromeCallResult(this.linkId, callId, result)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)

      await this.client
        .sendChromeCallResult(this.linkId, callId, {
          ok: false,
          error: `Extension failed to deliver result (${msg}).`,
        })
        .catch(() => {})
    }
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
  }

  private async loop(): Promise<void> {
    let backoffMs = 1500

    while (this.running && this.client && this.meta) {
      const controller = new AbortController()

      this.abort = controller
      this.callbacks.onStatus('connecting')
      try {
        await this.client.registerChromeLink({
          linkId: this.linkId,
          ...this.meta,
          extensionVersion: chrome.runtime.getManifest().version,
        })
        await this.client.openChromeLinkEvents(
          this.linkId,
          {
            onConnected: () => {
              backoffMs = 1500
              if (this.running) this.callbacks.onStatus('connected')
            },
            onCall: this.callbacks.onCall,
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
      this.callbacks.onStatus(this.running ? 'connecting' : 'disconnected')
      if (!this.running) break
      await new Promise<void>((resolve) => {
        this.reconnectTimer = setTimeout(resolve, backoffMs)
      })
      backoffMs = Math.min(15_000, backoffMs * 2)
    }
  }
}
