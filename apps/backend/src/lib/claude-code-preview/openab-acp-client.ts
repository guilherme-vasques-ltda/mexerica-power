// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { connectOpenAbAcpSocket, OpenAbConnectionClosedError } from './openab-acp-connect.ts'
import { OpenAbConnectionLostError, cancelSession, settlePendingCall } from './openab-acp-errors.ts'
import { OpenAbAcpLifecycle, attachmentPrompt } from './openab-acp-lifecycle.ts'
import { answerPermissionRequest } from './openab-acp-permission.ts'
import {
  acceptRuntimePrompt,
  promptMeta,
  resumeSessionAlive,
  sessionMeta,
} from './openab-acp-session.ts'
import { createCallTimer, refreshSessionTimers } from './openab-acp-timers.ts'
import { observeOpenAbSessionUpdates, routeOpenAbSessionUpdate } from './openab-acp-updates.ts'
import { createdSession } from './openab-session-created'
import { rememberPushedRuntimeState } from './runtime-state-store'
import { acpInitializeParams } from '@/mexerica/acp-initialize'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { publicSearchUnavailable } from '@/mexerica/engine/public-search-policy'
import { newOutput } from '@/mexerica/calm-shutdown/received-output'
import { noteSaved } from '@/mexerica/calm-shutdown/saved-output'
import { StaleHandoffAbortError } from '@/mexerica/handoff-turn-fence'
import { parseRuntimeFrame } from '@/mexerica/secrets/runtime-frame'
import { TriggerTimedOut } from '@/mexerica/trigger-timeout'
import { holdsTurn, promptWatchdog } from '@/mexerica/turn-guards/acp-hooks'

import type { SessionResumeFence } from '@/mexerica/handoff-admission'

import type { OpenAbAcpConnection } from './openab-acp-connect.ts'
import type {
  AcpHttpMcpServer,
  AcpSocket,
  OpenAbAcpClientOptions,
  OpenAbPermissionHandler,
  OpenAbSessionRuntime,
  PendingCall,
  PendingCallContext,
  PromptSessionContext,
} from './openab-acp-session.ts'
import type { OpenAbSessionUpdate } from './openab-acp-updates.ts'
import type { CreatedSession } from './openab-session-created'
import type { PreviewAgentUpdate, PreviewTextMetadata } from './preview-agent-update.ts'
import type { PromptAttachment } from './runtime-attachments'

export type { AcpHttpMcpServer, OpenAbAcpClientOptions } from './openab-acp-session.ts'
export type { OpenAbSessionUpdate } from './openab-acp-updates.ts'
export type { PreviewAgentUpdate } from './preview-agent-update.ts'

type SocketEvent = { code?: number; data?: unknown; message?: string; reason?: string }
type JsonRpcResult = Record<string, unknown>
export class OpenAbAcpClient extends OpenAbAcpLifecycle {
  private nextId = 1
  supportsComputerWait = false
  /** Mexerica: the runtime holds a prompt to `dev.openab/requiredModel`. */
  supportsRequiredModel = false
  private promptInstance: string | undefined
  private readonly pending = new Map<number, PendingCall>()
  private readonly sessionUpdateHandlers = new Map<
    string,
    Set<(update: OpenAbSessionUpdate) => void>
  >()
  private readonly cancelledSessions = new Set<string>()
  private readonly sessionResumeGenerations = new Map<
    string,
    { generation: number; handoffEpoch: number }
  >()
  private disconnected = false
  private socketCloseRequested = false
  private retireTimer: ReturnType<typeof setTimeout> | undefined
  private readonly socket: AcpSocket
  private readonly callTimeoutMs: number
  private readonly promptTimeoutMs: number
  private readonly promptWindows: [progressMs: number, firstOutputMs: number]
  private readonly retireGraceMs: number
  private constructor(connection: OpenAbAcpConnection) {
    super()
    this.socket = connection.socket
    this.callTimeoutMs = connection.callTimeoutMs
    this.promptTimeoutMs = connection.promptTimeoutMs
    this.promptWindows = [connection.promptProgressTimeoutMs, connection.promptFirstOutputTimeoutMs]
    this.retireGraceMs = connection.retireGraceMs
    connection.socket.addEventListener('message', this.onMessage)
    connection.socket.addEventListener('close', this.onDisconnect)
    connection.socket.addEventListener('error', this.onDisconnect)
  }

  static async connect(options: OpenAbAcpClientOptions): Promise<OpenAbAcpClient> {
    return new OpenAbAcpClient(await connectOpenAbAcpSocket(options))
  }

  async initialize(): Promise<JsonRpcResult> {
    const result = await this.call(
      'initialize',
      acpInitializeParams(),
      {},
      this.callTimeoutMs,
      true,
    )
    const capabilities = result.agentCapabilities as { _meta?: Record<string, unknown> } | undefined

    this.supportsComputerWait = capabilities?._meta?.['ai.mexerica/computerWait'] === 1
    this.supportsRequiredModel = capabilities?._meta?.['dev.openab/requiredModel'] === true
    const instance = capabilities?._meta?.['ai.mexerica/promptInstance']

    this.promptInstance = typeof instance === 'string' ? instance : undefined

    return result
  }
  /**
   * Creates the session. Its settings come up once the agent's own session
   * opens, as a `config_option_update` (see `createdSession`).
   */
  private attachResumeFenceMeta(
    systemPrompt: string | undefined,
    runtime: OpenAbSessionRuntime | undefined,
    fence?: SessionResumeFence,
  ): Record<string, unknown> {
    const baseMeta = sessionMeta(systemPrompt, runtime)

    if (
      fence?.generation === undefined &&
      fence?.handoffEpoch === undefined &&
      !fence?.reservationToken
    )
      return baseMeta

    return {
      _meta: {
        ...(baseMeta._meta as Record<string, unknown>),
        'dev.openab/resumeFence': {
          ...(fence.generation !== undefined ? { generation: fence.generation } : {}),
          ...(fence.handoffEpoch !== undefined ? { handoffEpoch: fence.handoffEpoch } : {}),
          ...(fence.reservationToken ? { reservationToken: fence.reservationToken } : {}),
        },
      },
    }
  }
  async createSession(
    cwd: string,
    mcpServers: AcpHttpMcpServer[] = [],
    systemPrompt?: string,
    runtime?: OpenAbSessionRuntime,
    fence?: SessionResumeFence,
  ): Promise<CreatedSession> {
    if (fence?.signal?.aborted) {
      throw new StaleHandoffAbortError('Reservation lost before session/new')
    }
    const result = await this.call(
      'session/new',
      {
        cwd,
        mcpServers,
        ...this.attachResumeFenceMeta(systemPrompt, runtime, fence),
      },
      { ...(fence?.signal ? { abortSignal: fence.signal } : {}) },
      this.callTimeoutMs,
      true,
    )
    const created = createdSession(result)

    if (fence?.generation !== undefined) {
      this.sessionResumeGenerations.set(created.sessionId, {
        generation: fence.generation,
        handoffEpoch: fence.handoffEpoch ?? 0,
      })
    }

    return created
  }
  async loadSession(
    sessionId: string,
    cwd: string,
    mcpServers: AcpHttpMcpServer[] = [],
    systemPrompt?: string,
    runtime?: OpenAbSessionRuntime,
    fence?: SessionResumeFence,
    received?: Record<string, unknown>,
  ): Promise<{ alive: boolean }> {
    if (fence?.signal?.aborted) {
      throw new StaleHandoffAbortError('Reservation lost before session/resume')
    }
    if (fence?.generation !== undefined) {
      const prev = this.sessionResumeGenerations.get(sessionId)
      const epoch = fence.handoffEpoch ?? 0

      if (
        prev !== undefined &&
        (fence.generation < prev.generation ||
          (fence.generation === prev.generation && epoch < prev.handoffEpoch))
      ) {
        throw new StaleHandoffAbortError('Superseded session/resume generation')
      }
      this.sessionResumeGenerations.set(sessionId, {
        generation: fence.generation,
        handoffEpoch: epoch,
      })
    }
    const { _meta: meta } = this.attachResumeFenceMeta(systemPrompt, runtime, fence)
    const allMeta = { ...(meta as Record<string, unknown> | undefined), ...received }

    return {
      alive: resumeSessionAlive(
        await this.call(
          'session/resume',
          {
            sessionId,
            cwd,
            mcpServers,
            ...(Object.keys(allMeta).length > 0 ? { _meta: allMeta } : {}),
          },
          { sessionId, ...(fence?.signal ? { abortSignal: fence.signal } : {}) },
        ),
      ),
    }
  }
  onSessionUpdate(sessionId: string, handler: (update: OpenAbSessionUpdate) => void): () => void {
    return observeOpenAbSessionUpdates(
      this.sessionUpdateHandlers,
      this.cancelledSessions,
      sessionId,
      handler,
    )
  }

  async prompt(
    sessionId: string,
    text: string,
    onTextDelta: (text: string, metadata?: PreviewTextMetadata) => void,
    onAgentUpdate?: (update: PreviewAgentUpdate) => void,
    onPermissionRequest?: OpenAbPermissionHandler,
    onAccepted?: () => void,
    context?: PromptSessionContext,
    attachments: PromptAttachment[] = [],
    lead = '',
  ): Promise<JsonRpcResult> {
    if (context?.publicSearch) {
      const { revision, signal } = context.publicSearch

      signal.throwIfAborted()
      if (
        !(this.socket instanceof DeviceRuntimeSocket) ||
        !(await this.socket.supportsPublicSearch(revision))
      )
        throw publicSearchUnavailable()
      signal.throwIfAborted()
    }
    this.cancelledSessions.delete(sessionId)
    const acknowledged = Boolean(onAccepted) || context?.triggerTimeoutMs !== undefined
    const meta = promptMeta(acknowledged, context)
    const watchdog = promptWatchdog(onAgentUpdate)
    const unregisterWatchdog = context?.onWatchdog?.(watchdog)

    return this.call(
      'session/prompt',
      attachmentPrompt(sessionId, text, attachments, meta, lead),
      {
        sessionId,
        onTextDelta,
        onAgentUpdate,
        onPermissionRequest,
        onAccepted,
        ...(acknowledged ? { accepted: false } : {}),
        watchdog,
        triggerTimeoutMs: context?.triggerTimeoutMs,
      },
      this.promptTimeoutMs,
      false,
      ...this.promptWindows,
    ).finally(() => {
      unregisterWatchdog?.()
      watchdog.dispose()
    })
  }
  cancel(sessionId: string, requireDelivery = false, stopBackground = false): void {
    if (this.sessionUpdateHandlers.has(sessionId)) this.cancelledSessions.add(sessionId)
    const delivered = cancelSession(this.socket, sessionId, stopBackground)

    if (delivered) {
      for (const call of this.pending.values()) {
        if (call.sessionId === sessionId) call.stopTriggerTimeout?.()
      }
    }
    this.closeRetiredTransportIfDrained()
    if (requireDelivery && !delivered) throw new Error('Failed to send runtime cancellation')
  }

  close(): void {
    this.closeSocket()
  }

  protected call(
    method: string,
    params: Record<string, unknown>,
    context: PendingCallContext & { abortSignal?: AbortSignal; triggerTimeoutMs?: number } = {},
    timeoutMs = this.callTimeoutMs,
    retireOnTimeout = false,
    progressWindowMs = 0,
    firstOutputMs = 0,
  ): Promise<JsonRpcResult> {
    const { abortSignal, triggerTimeoutMs, ...pendingContext } = context

    if (abortSignal?.aborted) {
      return Promise.reject(new StaleHandoffAbortError(`Reservation lost before ${method}`))
    }
    // No bytes sent. Calls already in flight still get OpenAbConnectionLostError.
    if (this.disconnected)
      return Promise.reject(new OpenAbConnectionClosedError('connection closed'))
    const id = this.nextId++

    return new Promise<JsonRpcResult>((resolve, reject) => {
      let triggerTimer: ReturnType<typeof setTimeout> | undefined
      const stopTriggerTimeout = () => clearTimeout(triggerTimer)
      const cleanup = () => {
        abortSignal?.removeEventListener('abort', onAbort)
        stopTriggerTimeout()
      }
      const onAbort = () => {
        const entry = this.pending.get(id)

        if (!entry) return
        clearTimeout(entry.timer)
        this.pending.delete(id)
        entry.reject(new StaleHandoffAbortError(`Reservation lost during ${method}`))
      }
      const onTimeout = (hard = false) => {
        // A person deciding or a tool still running is not a stuck turn.
        const entry = this.pending.get(id)

        if (!entry || (!hard && holdsTurn(entry))) return
        clearTimeout(entry.timer)
        this.pending.delete(id)
        entry.reject(
          hard
            ? new TriggerTimedOut()
            : timer.timeoutError(method, Boolean(pendingContext.sessionId)),
        )
        if (pendingContext.sessionId && entry.accepted !== false) {
          this.cancel(pendingContext.sessionId)
          // A stall still had live frames; only silence implicates the shared socket.
          if (!hard && !timer.stalled()) this.retireTransport()
        } else if (retireOnTimeout) this.retireTransport()
      }
      const timer = createCallTimer(onTimeout, timeoutMs, progressWindowMs, firstOutputMs)

      abortSignal?.addEventListener('abort', onAbort, { once: true })
      this.pending.set(id, {
        resolve: (value) => {
          cleanup()
          resolve(value)
        },
        reject: (err) => {
          cleanup()
          reject(err)
        },
        timer: timer.arm(),
        arm: timer.arm,
        ...pendingContext,
        ...(triggerTimeoutMs === undefined
          ? {}
          : {
              onAccepted: () => {
                triggerTimer = setTimeout(() => onTimeout(true), triggerTimeoutMs)
                pendingContext.onAccepted?.()
              },
              stopTriggerTimeout,
            }),
      })
      if (abortSignal?.aborted) {
        onAbort()

        return
      }
      this.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    })
  }

  private readonly onMessage = (event: SocketEvent) => {
    if (typeof event.data !== 'string') return

    let frame: unknown

    try {
      // The runtime relays agent and terminal output; keep backend tokens out of it.
      frame = parseRuntimeFrame(event.data)
    } catch {
      return
    }
    if (!frame || typeof frame !== 'object') return

    const message = frame as Record<string, unknown>

    if (this.routeRuntimeFrame(message.method, message.params)) return
    if (message.method === '_openab/session/prompt_accepted') {
      acceptRuntimePrompt(this.pending, message.params)

      return
    }
    if (message.method === 'session/update') {
      if (this.hears(message.params) && !newOutput(message.params, noteSaved)) return
      refreshSessionTimers(this.pending.values(), message.params)
      rememberPushedRuntimeState(this, message.params)
      routeOpenAbSessionUpdate({
        params: message.params,
        pending: [...this.pending.values()],
        handlers: this.sessionUpdateHandlers,
        cancelledSessions: this.cancelledSessions,
      })

      return
    }

    if (message.method === 'session/request_permission' && typeof message.id === 'number') {
      void answerPermissionRequest({
        params: message.params,
        targets: [...this.pending.values()].filter((call) => call.accepted !== false),
        sessionFallback: (sessionId) => this.sessionPermissionHandler(sessionId),
        send: (result) => {
          this.socket.send(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }))
        },
      })

      return
    }

    if (typeof message.id !== 'number') return
    const pending = this.pending.get(message.id)

    if (!pending) return
    this.pending.delete(message.id)
    const observed = pending.sessionId && this.sessionUpdateHandlers.has(pending.sessionId)

    settlePendingCall(pending, message, observed ? this.cancelledSessions : undefined)
    this.closeRetiredTransportIfDrained()
  }

  /** What arrives where nobody listens any more was not received. */
  private hears(params: unknown): boolean {
    const { sessionId } = (params ?? {}) as { sessionId?: string }

    if (!sessionId) return false

    return (
      this.sessionUpdateHandlers.has(sessionId) ||
      [...this.pending.values()].some((call) => call.sessionId === sessionId && call.onTextDelta)
    )
  }

  private retireTransport(): void {
    if (!this.hasRetired()) {
      this.retire()
      this.retireTimer = setTimeout(() => {
        this.closeSocket()
      }, this.retireGraceMs)
    }
    this.closeRetiredTransportIfDrained()
  }

  private closeRetiredTransportIfDrained(): void {
    if (
      !this.hasRetired() ||
      this.pending.size > 0 ||
      this.disconnected ||
      this.socketCloseRequested
    )
      return
    this.closeSocket()
  }

  private closeSocket(): void {
    if (this.disconnected || this.socketCloseRequested) return
    this.socketCloseRequested = true
    if (this.retireTimer) clearTimeout(this.retireTimer)
    this.retireTimer = undefined
    this.socket.close()
  }

  private readonly onDisconnect = (event?: { reason?: string }) => {
    if (this.disconnected) return
    this.disconnected = true
    if (this.retireTimer) clearTimeout(this.retireTimer)
    this.retireTimer = undefined
    // A runtime that drops on a prompt never admitted would be woken for it again, forever.
    if ([...this.pending.values()].some((call) => call.accepted === false)) this.retire()
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(
        new OpenAbConnectionLostError(
          event?.reason,
          pending.accepted === true,
          this.promptInstance,
        ),
      )
    }
    this.pending.clear()
    // Observers hear nothing: a lost transport is not the end of the agent's
    // turn, which goes on once the session reattaches (#704).
    this.sessionUpdateHandlers.clear()
    this.cancelledSessions.clear()
    this.disconnect()
  }
}
