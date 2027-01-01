// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Wire-level types for the OpenAB ACP client and the session-creation
// options it forwards to the runtime's inner claude-agent-acp session.
import { takeResponsesAttachmentMeta } from '@/mexerica/engine/responses-attachments'

import { runtimeCapability } from './openab-acp-runtime-meta'
import { runsBehindAcpShim } from './runtime-provider'
import { ownRequestMeta } from '@/mexerica/own-request/own-request'
import { turnUndoMeta } from '@/mexerica/turn-undo/meta'

import type { ProjectMemoryGrant } from './private-task'
import type { ProjectFolderGrant } from '@/mexerica/projects/agent-folder'
import type { TurnUndoContext } from '@/mexerica/turn-undo/meta'
import type { OpenAbPermissionRequest } from './openab-acp-permission'
import type { PreviewAgentUpdate, PreviewTextMetadata } from './preview-agent-update'
import type { OpenAbProvider } from './runtime-provider'
import type { EngineTopicRelay } from '@/mexerica/engine/topic-host'
import type { TurnWatchdog } from '@/mexerica/turn-guards/turn-watchdog'

export type PendingCall = {
  resolve: (value: Record<string, unknown>) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  /** Re-arms this call's timer; `progress` also restarts its progress window. */
  arm: (progress?: boolean) => ReturnType<typeof setTimeout>
  sessionId?: string
  onTextDelta?: (text: string, metadata?: PreviewTextMetadata) => void
  onAgentUpdate?: (update: PreviewAgentUpdate) => void
  onPermissionRequest?: OpenAbPermissionHandler
  onAccepted?: () => void
  accepted?: boolean
  stopTriggerTimeout?: () => void
  /** Mexerica: tells a person's wait and a silent tool apart from a stuck turn. */
  watchdog?: TurnWatchdog
}

type SocketEvent = {
  data?: unknown
  code?: number
  message?: string
  reason?: string
}

export type AcpSocket = {
  readonly readyState: number
  readonly protocol?: string
  addEventListener(type: string, listener: (event: SocketEvent) => void): void
  removeEventListener(type: string, listener: (event: SocketEvent) => void): void
  send(data: string): void
  close(): void
}

export type SocketFactory = (url: string, protocols: string[]) => AcpSocket

// ACP-shape HTTP MCP server declaration, forwarded verbatim to the runtime's
// inner claude-agent-acp session (headers as {name, value} pairs, not a map).
export type AcpHttpMcpServer = {
  name: string
  type: 'http'
  url: string
  headers: { name: string; value: string }[]
}

export type OpenAbAcpClientOptions = {
  url: string
  /** Dialled instead of `url`: the tunnel of a hosted runtime that joined as a device. */
  tunnelUrl?: string
  authKey: string
  socketFactory?: SocketFactory
  connectTimeoutMs?: number
  callTimeoutMs?: number
  /** A prompt's windows of inactivity, of no turn progress and of no first model output. */
  promptTimeoutMs?: number
  promptProgressTimeoutMs?: number
  promptFirstOutputTimeoutMs?: number
  retireGraceMs?: number
}

/** Model settings the runtime applies when it creates the session. */
export type RuntimeDefaults = { model?: string; fast?: string; effort?: string }

export type OpenAbSessionRuntime = {
  defaults?: RuntimeDefaults
  provider?: OpenAbProvider
  env?: Record<string, string>
  workingDirectory?: string
  /** Mexerica: nothing is prompted unless the agent is on this model. */
  requiredModel?: string
}

export type OpenAbPermissionOption = {
  optionId: string
  name: string
  kind: string
}

export type { OpenAbPermissionRequest }

export type OpenAbPermissionOutcome = {
  outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' }
}

export type OpenAbPermissionHandler = (
  request: OpenAbPermissionRequest,
) => Promise<OpenAbPermissionOutcome>

export const supportsPermissionRelay = (initializeResult: unknown) =>
  runtimeCapability(initializeResult, 'dev.openab/permissionRelay') === true

export const supportsRuntimeAuthority = (initializeResult: Record<string, unknown>) =>
  runtimeCapability(initializeResult, 'dev.openab/sessionAuthority') === 2

/** The runtime accepts `_openab/session/credentials` while a turn runs. */
export const supportsCredentialRefresh = (initializeResult: Record<string, unknown>) =>
  runtimeCapability(initializeResult, 'dev.openab/credentialRefresh') === true

// The skills credential names the turn's sender, whose personal skills the runtime
// re-syncs before each prompt. MEXERICA_AI_TOKEN is the turn's permission to spend IA do Mexerica.
const REFRESHED_CREDENTIALS = [
  'NUPHOS_TOKEN',
  'NUPHOS_PLAN_API_TOKEN',
  'NUPHOS_RUNTIME_SKILLS_TOKEN',
  'MEXERICA_AI_TOKEN',
] as const

// OpenAB rewrites these as per-session files on every prompt, so a live agent
// reads the current value instead of the one its process env was spawned with.
export function sessionCredentials(env: Record<string, string> = {}) {
  return Object.fromEntries(REFRESHED_CREDENTIALS.filter((key) => env[key]).map((k) => [k, env[k]]))
}

// What OpenAB reads itself: credentials to refresh, and the folder it spawns the agent in.
function openabMeta({ env, workingDirectory: dir, requiredModel }: OpenAbSessionRuntime = {}) {
  const credentials = sessionCredentials(env)
  const meta = {
    ...(Object.keys(credentials).length > 0 ? { 'dev.openab/credentials': credentials } : {}),
    ...(requiredModel ? { 'dev.openab/requiredModel': requiredModel } : {}),
  }

  return dir ? { ...meta, 'dev.openab/workingDir': dir } : meta
}

// claude-agent-acp reads `_meta.systemPrompt` on session/new and session/load:
// the object form is merged onto the `claude_code` preset, so `append` adds
// Nuphos's context without replacing Claude Code's own system prompt.
function claudeCodeOptions(runtime: OpenAbSessionRuntime | undefined): {
  claudeCode?: { options: Record<string, unknown> }
} {
  return runtime?.env ? { claudeCode: { options: { env: runtime.env } } } : {}
}

export function sessionMeta(
  systemPrompt: string | undefined,
  runtime: OpenAbSessionRuntime | undefined,
): Record<string, unknown> {
  if (runtime?.provider === 'codex') {
    return {
      _meta: {
        'dev.openab/permissionPolicy': 'relay',
        'ai.nuphos/runtimeAuthority': 2,
        ...openabMeta(runtime),
        ...(runtime.defaults ? { 'ai.nuphos/runtimeDefaults': runtime.defaults } : {}),
        'ai.nuphos/codex': {
          ...(systemPrompt ? { developerInstructions: systemPrompt } : {}),
          ...(runtime.env ? { env: runtime.env } : {}),
        },
      },
    }
  }
  // Agents behind the runtime's ACP shim get one shape, which the shim turns into
  // whatever each agent accepts (apps/runtime/image/acp-shim.mjs).
  if (runtime?.provider && runsBehindAcpShim(runtime.provider)) {
    return {
      _meta: {
        'dev.openab/permissionPolicy': 'relay',
        'ai.nuphos/runtimeAuthority': 2,
        ...openabMeta(runtime),
        ...(runtime.defaults ? { 'ai.nuphos/runtimeDefaults': runtime.defaults } : {}),
        'ai.nuphos/session': {
          ...(systemPrompt ? { systemPrompt } : {}),
          ...(runtime.env ? { env: runtime.env } : {}),
        },
      },
    }
  }
  const meta = {
    'dev.openab/permissionPolicy': 'relay',
    'ai.nuphos/runtimeAuthority': 2,
    ...openabMeta(runtime),
    ...(runtime?.defaults ? { 'ai.nuphos/runtimeDefaults': runtime.defaults } : {}),
    ...(systemPrompt ? { systemPrompt: { append: systemPrompt } } : {}),
    ...claudeCodeOptions(runtime),
  }

  return { _meta: meta }
}

export type PromptSessionContext = {
  mcpServers: AcpHttpMcpServer[]
  systemPrompt?: string
  runtime?: OpenAbSessionRuntime
  /** Changed standing instructions for this prompt only; the Codex adapter injects them. */
  instructionsUpdate?: string
  projectMemory?: ProjectMemoryGrant
  projectFolder?: ProjectFolderGrant
  engineTopicRelay?: EngineTopicRelay
  computerWaitDelivery?: { id: string; expiresAtMs: number }
  publicSearch?: { revision: string; signal: AbortSignal }
  triggerTimeoutMs?: number
  /** Stable execution id (`activeTurnKey`) bound on OpenAB for execution-bound steering (MEP-900). */
  executionId?: string
  /** Mexerica: registers the active turn's watchdog while `session/prompt` runs. */
  onWatchdog?: (watchdog: TurnWatchdog) => () => void
  turn?: Partial<TurnUndoContext>
  ownRequest?: string
}

// Re-presents the turn's session context on every prompt. OpenAB stores it for
// respawns and refreshes the live agent's credential files from it.
export function promptMeta(
  acknowledge: boolean,
  context: PromptSessionContext | undefined,
): Record<string, unknown> {
  const meta = {
    ...takeResponsesAttachmentMeta(context?.runtime?.provider),
    ...(acknowledge ? { 'ai.nuphos/acknowledgePrompt': true } : {}),
    ...(context
      ? {
          // Also names this send, so a restarted runtime can tell whether its agent ever had it.
          ...(context.executionId
            ? {
                'ai.mexerica/executionId': context.executionId,
                'ai.nuphos/promptId': context.executionId,
              }
            : {}),
          ...turnUndoMeta(context.turn),
          ...ownRequestMeta(context.ownRequest),
          ...(context.projectMemory ? { 'ai.mexerica/projectMemory': context.projectMemory } : {}),
          ...(context.projectFolder ? { 'ai.mexerica/projectFolder': context.projectFolder } : {}),
          ...(context.computerWaitDelivery
            ? {
                'ai.mexerica/computerWait': {
                  ...context.computerWaitDelivery,
                  sentAtMs: Date.now(),
                },
              }
            : {}),
          'dev.openab/sessionMeta': {
            ...(sessionMeta(context.systemPrompt, context.runtime)._meta as object),
            ...(context.runtime?.provider === 'mexerica-engine' && context.engineTopicRelay
              ? { 'ai.mexerica/botTopicRelay': context.engineTopicRelay }
              : {}),
            // Other agents read it in the prompt text.
            'ai.nuphos/instructionsUpdate':
              (context.runtime?.provider === 'codex' && context.instructionsUpdate) || undefined,
          },
          'dev.openab/mcpServers': context.mcpServers,
        }
      : {}),
  }

  return Object.keys(meta).length > 0 ? { _meta: meta } : {}
}

/**
 * Reads the pool-liveness flag a newer gateway reports on `session/resume`.
 * Gateway-side resume is bookkeeping and succeeds even when the pool has
 * evicted the inner agent session; when the field is absent (older gateway),
 * assume alive so behavior is unchanged.
 */
export function resumeSessionAlive(result: Record<string, unknown>): boolean {
  const meta = result._meta

  if (!meta || typeof meta !== 'object') return true

  return (meta as Record<string, unknown>)['dev.openab/sessionAlive'] !== false
}

export { runtimeBuildInfo, runtimeJobs } from './openab-acp-runtime-meta'

/** Runtime acknowledgement selects the output owner among concurrent commands. */
export function acceptRuntimePrompt(pendingCalls: Map<number, PendingCall>, raw: unknown): void {
  if (!raw || typeof raw !== 'object') return
  const params = raw as { requestId?: number; sessionId?: string }
  const pending = params.requestId === undefined ? undefined : pendingCalls.get(params.requestId)

  if (pending?.sessionId === params.sessionId && pending?.accepted === false) {
    pending.accepted = true
    pending.onAccepted?.()
  }
}

export type PendingCallContext = Pick<
  PendingCall,
  | 'sessionId'
  | 'onTextDelta'
  | 'onAgentUpdate'
  | 'onPermissionRequest'
  | 'onAccepted'
  | 'accepted'
  | 'watchdog'
>
