// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ownRequestMeta } from '@/mexerica/own-request/own-request'

import { sessionCredentials } from './openab-acp-session'

import type { OpenAbPermissionHandler, PendingCallContext } from './openab-acp-session'
import type { PromptAttachment } from './runtime-attachments'

export type RuntimeJobRequest = {
  jobId: string
  job: string
  stdin: string
  env: Record<string, string>
  timeoutMs: number
  maxStdoutBytes: number
}

export abstract class OpenAbAcpLifecycle {
  onTerminalFrame?: (frame: unknown) => void
  terminalRequest(
    operation: 'start' | 'input' | 'resize' | 'close' | 'ack',
    params: Record<string, unknown>,
  ) {
    return this.call(`_openab/runtime/terminal/${operation}`, params)
  }
  protected routeRuntimeFrame(method: unknown, params: unknown): boolean {
    if (method === '_openab/runtime/terminal/frame') {
      this.onTerminalFrame?.((params as { frame?: unknown })?.frame)

      return true
    }
    if (method === '_openab/runtime/login/frame') {
      this.routeRuntimeLoginFrame(params)

      return true
    }

    return false
  }

  protected abstract call(
    method: string,
    params: Record<string, unknown>,
    context?: PendingCallContext,
    timeoutMs?: number,
    retireOnTimeout?: boolean,
  ): Promise<Record<string, unknown>>

  runJob(request: RuntimeJobRequest, callTimeoutMs: number): Promise<Record<string, unknown>> {
    return this.call('_openab/runtime/job', request, {}, callTimeoutMs)
  }

  /** `lead` goes ahead of the attachments and text, as in a prompt: the sender's attribution. */
  steerSession(
    sessionId: string,
    text: string,
    messageId: string,
    attachments: PromptAttachment[] = [],
    lead = '',
    executionId?: string,
    options?: { quiet?: boolean; ownRequest?: string },
  ): Promise<Record<string, unknown>> {
    const own = options?.ownRequest

    return this.call(
      '_openab/session/steer',
      {
        ...attachmentPrompt(
          sessionId,
          text,
          attachments,
          own ? { _meta: ownRequestMeta(own) } : {},
          lead,
        ),
        messageId,
        ...(executionId ? { executionId } : {}),
        ...(options?.quiet ? { quiet: true } : {}),
      },
      {},
      undefined,
      true,
    )
  }

  /**
   * Replaces the session's credentials while it still holds `expected`'s. The
   * runtime takes this only from a runtime-control connection.
   */
  refreshCredentials(
    sessionId: string,
    expected: Record<string, string> | undefined,
    next: Record<string, string> | undefined,
  ) {
    return this.call('_openab/session/credentials', {
      sessionId,
      expected: sessionCredentials(expected),
      credentials: sessionCredentials(next),
    })
  }

  getRuntimeExecutionState(): Promise<Record<string, unknown>> {
    return this.call('_openab/runtime/state', {})
  }

  /**
   * Mexerica (MEP-796): what became of a held send's delivery id. An id the runtime never saw is
   * revoked by the question, so `unsent` is final. Needs a runtime-control connection.
   */
  computerWaitReceipt(deliveryId: string): Promise<Record<string, unknown>> {
    return this.call('_mexerica/computerWait/receipt', { deliveryId })
  }

  /**
   * Starts the runtime's own device sign-in. The device code, then an `exited` frame
   * with the command's exit code, arrive on `onRuntimeLoginFrame`.
   */
  runtimeLogin(attemptId: string): Promise<Record<string, unknown>> {
    return this.call('_openab/runtime/login', { attemptId })
  }
  cancelRuntimeLogin(attemptId: string): Promise<Record<string, unknown>> {
    return this.call('_openab/runtime/login/cancel', { attemptId })
  }
  /** One line for the running sign-in's stdin, such as a pasted authorization code. */
  runtimeLoginInput(attemptId: string, text: string): Promise<Record<string, unknown>> {
    return this.call('_openab/runtime/login/input', { attemptId, text })
  }

  private readonly runtimeLoginHandlers = new Map<string, (frame: unknown) => void>()

  onRuntimeLoginFrame(attemptId: string, handler: (frame: unknown) => void): () => void {
    this.runtimeLoginHandlers.set(attemptId, handler)

    return () => {
      if (this.runtimeLoginHandlers.get(attemptId) === handler)
        this.runtimeLoginHandlers.delete(attemptId)
    }
  }

  protected routeRuntimeLoginFrame(params: unknown): void {
    if (!params || typeof params !== 'object') return
    const { attemptId, frame } = params as { attemptId?: unknown; frame?: unknown }

    if (typeof attemptId !== 'string') return
    this.runtimeLoginHandlers.get(attemptId)?.(frame)
  }

  sessionRequests(
    sessionId: string,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return this.call('_openab/session/requests', { ...params, sessionId })
  }
  /** Ends the session on the runtime: its agent stops and the process exits. */
  closeSession(sessionId: string): Promise<Record<string, unknown>> {
    return this.call('session/close', { sessionId })
  }
  /** True once, for a prompt the runtime can now never hand its agent, or never got (`sentTo`). */
  async reclaimPrompt(
    sessionId: string,
    promptId: string,
    sentTo?: string,
    /** Mexerica (MEP-3161): one its agent, now gone, had but began no tool of. */
    unstarted = false,
  ): Promise<boolean> {
    const which = { ...(sentTo ? { instance: sentTo } : {}), ...(unstarted ? { unstarted } : {}) }
    const params = { sessionId, promptId, ...which }
    const given = await this.call('_openab/session/reclaim_prompt', params)

    return (unstarted ? given.unstarted : given.undelivered) === true
  }

  getSessionExecutionState(sessionId: string): Promise<Record<string, unknown>> {
    return this.call('_openab/session/state', { sessionId })
  }

  /** Mexerica: once answered, all this session said was received here and the rest waits. */
  detachSession(sessionId: string, timeoutMs: number): Promise<Record<string, unknown>> {
    return this.call('_openab/session/detach', { sessionId }, {}, timeoutMs)
  }

  getSessionConfigOptions(
    sessionId: string,
    restore?: Record<string, unknown>,
    /** Mexerica: `prepare` starts the agent as a prompt would, also when nothing is saved yet. */
    { prepare }: { prepare?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    return this.call('_openab/session/config_options', {
      sessionId,
      ...(restore ? { restore } : {}),
      ...(restore && prepare ? { prepare: true } : {}),
    })
  }
  /** What a new session would offer, read from an agent the runtime starts and stops. */
  getAgentConfigOptions(model?: string): Promise<Record<string, unknown>> {
    return this.call('_openab/agent/config_options', model ? { model } : {}, {}, 60_000)
  }
  setSessionConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<Record<string, unknown>> {
    return this.call('session/set_config_option', { sessionId, configId, value })
  }

  private readonly closedHandlers = new Set<() => void>()
  private readonly retiredHandlers = new Set<() => void>()
  private readonly sessionPermissionHandlers = new Map<string, OpenAbPermissionHandler>()
  private retired = false

  onClosed(handler: () => void): () => void {
    this.closedHandlers.add(handler)

    return () => this.closedHandlers.delete(handler)
  }

  /**
   * A half-open transport can keep its socket open while dropping every ACP
   * frame. Retiring removes it from new-turn selection without closing the
   * team-shared connection out from under unrelated in-flight sessions.
   */
  onRetired(handler: () => void): () => void {
    this.retiredHandlers.add(handler)

    return () => this.retiredHandlers.delete(handler)
  }

  /**
   * Answers permission requests for one session while no prompt is pending.
   * The runtime starts turns on its own — a ScheduleWakeup firing, a
   * background task reporting back — and a governed tool call in such a turn
   * has no `session/prompt` to attach its approval to; without a handler here
   * it fails closed and the agent sees the tool aborted.
   */
  onSessionPermission(sessionId: string, handler: OpenAbPermissionHandler): () => void {
    this.sessionPermissionHandlers.set(sessionId, handler)

    return () => {
      if (this.sessionPermissionHandlers.get(sessionId) === handler) {
        this.sessionPermissionHandlers.delete(sessionId)
      }
    }
  }

  protected sessionPermissionHandler(sessionId: string): OpenAbPermissionHandler | undefined {
    return this.sessionPermissionHandlers.get(sessionId)
  }

  protected retire(): void {
    if (this.retired) return
    this.retired = true
    for (const handler of this.retiredHandlers) handler()
    this.retiredHandlers.clear()
  }

  protected hasRetired(): boolean {
    return this.retired
  }

  protected disconnect(): void {
    this.retiredHandlers.clear()
    this.sessionPermissionHandlers.clear()
    // The runtime ends a sign-in whose connection closed, so its frames stop here too.
    for (const handler of this.runtimeLoginHandlers.values())
      handler({ type: 'exited', exitCode: -1 })
    this.runtimeLoginHandlers.clear()
    for (const handler of this.closedHandlers) handler()
    this.closedHandlers.clear()
  }
}

/**
 * The user's own text is the last block: Claude Code reads a slash command only
 * there, so everything Nuphos adds (attribution, recall, history, attachments)
 * goes in the blocks before it.
 */
export function attachmentPrompt(
  sessionId: string,
  text: string,
  attachments: PromptAttachment[],
  meta: Record<string, unknown>,
  lead = '',
) {
  const current = (meta._meta as Record<string, unknown> | undefined)?.[
    'mexerica/responsesAttachments'
  ]

  return {
    sessionId,
    prompt: [
      ...(lead && !current ? [{ type: 'text', text: lead }] : []),
      ...(current ? [] : attachments).flatMap(({ description, ...link }) =>
        description ? [link, { type: 'text', text: `${link.uri}: ${description}` }] : [link],
      ),
      ...(text ? [{ type: 'text', text }] : []),
    ],
    ...meta,
  }
}
