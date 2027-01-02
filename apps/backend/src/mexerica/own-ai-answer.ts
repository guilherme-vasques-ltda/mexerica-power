// One short answer from the AI a conversation already runs on, in a session of its own that has no
// tools, no files, no history and no other server: the text it reads can never make it act.
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { localRuntimeStatus } from '@/lib/claude-code-preview/local-runtime-report'
import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { supportsRuntimeAuthority } from '@/lib/claude-code-preview/openab-acp-session'
import {
  denyAllPermissions,
  restrictedPiRuntime,
  restrictedTurnRuntime,
  TOOLLESS_TURN_ENV,
  toollessTurnRuntime,
} from '@/mexerica/berga/autopilot-toolless'

import { completeViaMexericaAi } from './berga/autopilot-gateway'
import { mayAnswerOn } from './chrome-extension/model-lock'
import { ENGINE } from './engine/report'
import { MEXERICA_AI_PROVIDER } from './pi-mexerica-ai'

import type {
  OpenAbPermissionHandler,
  OpenAbSessionRuntime,
} from '@/lib/claude-code-preview/openab-acp-session'
import type {
  TurnUsageReport,
  PreviewAgentUpdate,
} from '@/lib/claude-code-preview/preview-agent-update'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

export type ToollessClient = Pick<
  OpenAbAcpClient,
  'initialize' | 'createSession' | 'prompt' | 'cancel' | 'closeSession' | 'close'
>
type ProjectFilesLock = { mark: string; system: string; permit: OpenAbPermissionHandler }

export type ToollessQuestion<Text = string> = {
  provider: OpenAbProvider | undefined
  endpoint: TeamRuntimeEndpoint
  system: string
  text: Text
  model?: string
  nativeDecision?: boolean
  /**
   * The one thing a session may do besides answering: read through tools its own computer adds, each
   * call asked about. Only a runtime with that `mark` is told of it; any other answers without.
   */
  files?: ProjectFilesLock & {
    key: string
    /** For a runtime that also holds `writes.mark`: the request it may prepare changes for. */
    writes?: ProjectFilesLock & { request: string }
  }
  /** The conversation asked for; the AI built into Desktop needs it to open a session. */
  scope?: { teamId: string; sessionId: string }
  /** Whose Mexerica AI answers when the model is one of its routes, which Pi reaches only in a turn. */
  payerUserId?: string
  /** Another conversation the text comes from, such as the chat it sums up. */
  about?: string
  /** Asked once the session is open, right before the text goes to the AI; false sends nothing. */
  ready?: () => Promise<boolean>
  /** The runtime's reported usage for the turn, when it reports one. */
  onUsage?: (report: TurnUsageReport) => void
  maxChars: number
  timeoutMs: number
  signal: AbortSignal
}

const MEXERICA_AI = `${MEXERICA_AI_PROVIDER}/`

/** The AIs that can prove a session of theirs has no tools. */
export const answersWithoutTools = (provider: OpenAbProvider | undefined) =>
  provider === 'claude-code' || provider === 'pi' || provider === ENGINE

function provesToolless(provider: OpenAbProvider | undefined, init: Record<string, unknown>) {
  if (provider !== ENGINE) return toollessTurnRuntime(init)
  const caps = init.agentCapabilities as { _meta?: Record<string, unknown> } | undefined

  return caps?._meta?.['ai.mexerica/toollessTurn'] === 1
}

/** The engines whose computer can add the project files, each saying so with the same mark. */
function holdsLock(
  provider: OpenAbProvider | undefined,
  init: Record<string, unknown>,
  mark: string,
) {
  if (provider === 'claude-code') return restrictedTurnRuntime(init, mark)

  return provider === 'pi' && restrictedPiRuntime(init, mark)
}

const dial = (endpoint: TeamRuntimeEndpoint): Promise<ToollessClient> =>
  OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 15_000, promptTimeoutMs: 30_000 })

/** A text that costs something to make: asked for only once the session is open and `ready`. */
type LaterText = () => Promise<string>
type Connect = (endpoint: TeamRuntimeEndpoint) => Promise<ToollessClient>

/** A Pi with no key answers its turns through Mexerica AI. One whose key was refused is not that. */
async function piWithoutKeys({ runtimeId }: TeamRuntimeEndpoint) {
  if (!runtimeId) return false
  const status = await localRuntimeStatus(runtimeId, {
    getPresence: (userId, deviceId) => runtimePresenceStore().get(userId, deviceId),
    ended: () => Promise.resolve(false),
  })

  return status.authenticated === false
}

/** The same question to a Mexerica AI route: the server asks it, with no session and no tools. */
async function viaMexericaAi(
  question: ToollessQuestion<string | LaterText>,
  routeId: string | undefined,
  complete: typeof completeViaMexericaAi,
): Promise<string | undefined> {
  const { scope, payerUserId: userId, system, text, maxChars, timeoutMs } = question

  if (!scope || !userId || question.nativeDecision) return
  const signal = AbortSignal.any([question.signal, AbortSignal.timeout(timeoutMs)])

  if (question.ready && !(await question.ready())) return
  const asked = typeof text === 'function' ? await text() : text

  if (signal.aborted) return
  const answer = await complete({ userId, teamId: scope.teamId }, system, asked, signal, {
    routeId,
    maxTokens: Math.max(64, Math.ceil(maxChars / 2)),
  })

  if (signal.aborted || !answer || answer.length > maxChars) return

  return redactSignedTokens(answer.trim()) || undefined
}

/** The answer, or nothing when the AI cannot prove it has no tools, is cut short or says nothing. */
export async function ownAiAnswerLater(
  question: ToollessQuestion<string | LaterText>,
  connect: Connect = dial,
  complete = completeViaMexericaAi,
  keyless = piWithoutKeys,
): Promise<string | undefined> {
  const { provider, endpoint, system, text, model, scope, maxChars, timeoutMs, signal } = question

  if (signal.aborted || !answersWithoutTools(provider)) return
  if (!(await mayAnswerOn(provider, model, [scope?.sessionId, question.about]))) return
  if (provider === 'pi' && model?.startsWith(MEXERICA_AI))
    return viaMexericaAi(question, model.slice(MEXERICA_AI.length), complete)
  if (provider === 'pi' && !model && (await keyless(endpoint)))
    return viaMexericaAi(question, undefined, complete)
  const client = await connect(endpoint)
  let sessionId: string | undefined
  let answer = ''
  const cancel = () => {
    if (sessionId) client.cancel(sessionId)
    client.close()
  }
  let expired = false
  let usageReport: TurnUsageReport | undefined
  const onAgentUpdate = question.onUsage
    ? (update: PreviewAgentUpdate) => {
        if (update.kind !== 'turn-usage') return
        const { kind: _kind, ...report } = update

        usageReport = report
        question.onUsage?.(report)
      }
    : undefined
  const deadline = setTimeout(() => {
    expired = true
    cancel()
  }, timeoutMs)

  signal.addEventListener('abort', cancel, { once: true })
  try {
    const initialized = await client.initialize()

    if (
      signal.aborted ||
      !provesToolless(provider, initialized) ||
      !supportsRuntimeAuthority(initialized)
    )
      return
    if (question.nativeDecision) {
      const caps = initialized.agentCapabilities as { _meta?: Record<string, unknown> } | undefined

      if (provider !== ENGINE || !model || caps?._meta?.['ai.mexerica/replyDecision'] !== 1) return
    }
    const files =
      question.files && holdsLock(provider, initialized, question.files.mark)
        ? question.files
        : undefined
    const writes =
      files?.writes && holdsLock(provider, initialized, files.writes.mark)
        ? files.writes
        : undefined
    const instructions = (writes ?? files)?.system ?? system
    const runtime: OpenAbSessionRuntime = {
      provider,
      env: {
        [TOOLLESS_TURN_ENV]: '1',
        ...(files ? { MEXERICA_PROJECT_FILES: files.key } : {}),
        ...(writes ? { MEXERICA_PROJECT_STAGE: writes.request } : {}),
        ...(question.nativeDecision && model ? { MEXERICA_REPLY_DECISION: model } : {}),
        ...(provider === ENGINE && scope
          ? { NUPHOS_TEAM_ID: scope.teamId, NUPHOS_SESSION_ID: scope.sessionId }
          : {}),
      },
      ...(model && !question.nativeDecision ? { defaults: { model } } : {}),
    }

    sessionId = (await client.createSession('/workspace', [], instructions, runtime)).sessionId
    if (question.ready && !(await question.ready())) return
    if (signal.aborted) return
    const asked = typeof text === 'function' ? await text() : text

    if (signal.aborted || expired) return
    const result = await client.prompt(
      sessionId,
      asked,
      (delta) => {
        answer += delta
        if (answer.length > maxChars) cancel()
      },
      onAgentUpdate,
      (writes ?? files)?.permit ?? denyAllPermissions,
      undefined,
      // Desktop reads the session's settings again on each request.
      provider === ENGINE ? { mcpServers: [], systemPrompt: system, runtime } : undefined,
    )

    if (!usageReport && question.onUsage && result.usage && typeof result.usage === 'object')
      question.onUsage({
        usage: result.usage,
        ...(typeof result.stopReason === 'string' ? { stopReason: result.stopReason } : {}),
      })
    if (!signal.aborted && result.stopReason === 'end_turn' && answer.length <= maxChars)
      return redactSignedTokens(answer.trim()) || undefined
  } catch (error) {
    // An intentionally cut or oversized response must not trigger a second generation.
    if (answer.length > maxChars) return
    throw error
  } finally {
    clearTimeout(deadline)
    signal.removeEventListener('abort', cancel)
    try {
      if (sessionId) await client.closeSession(sessionId).catch(() => {})
    } finally {
      client.close()
    }
  }
}

/** The same with the text already in hand. */
export const ownAiAnswer: (
  question: ToollessQuestion,
  connect?: Connect,
) => Promise<string | undefined> = ownAiAnswerLater
