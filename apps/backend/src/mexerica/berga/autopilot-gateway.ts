// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { chatRoutes } from '@/config/mexerica-ai-gateway'
import { isRuntimeAuthRequired } from '@/lib/claude-code-preview/acp-refusal-notice'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { forwardChatCompletion } from '../ai-gateway'
import { mexericaAiAllowed } from '../ai-gateway-account'
import { mongoAiGatewayStore } from '../ai-gateway-store'
import { buildStableChatMessages } from '../cache-prefix'
import { meterAiUsage } from '../metering/sources'

import type { AiGatewaySettings, AiGatewayStore, ForwardInput } from '../ai-gateway'
import type { Scope } from './proposal-store'

const MAX_TOKENS = 512

/** IA do Mexerica answered, so the call was paid, but the answer cannot be used. */
export class GatewayUnusableError extends Error {
  constructor() {
    super('IA do Mexerica returned an unusable answer')
  }
}

/** Any gateway failure means "try the runtime", except an answer already paid for. */
export function gatewayOrNull(error: unknown): null {
  if (error instanceof GatewayUnusableError) throw error

  return null
}

export type GatewayClassifyDeps = {
  settings: AiGatewaySettings
  store: AiGatewayStore
  allowed: (userId: string) => Promise<boolean>
  plan: (teamId: string) => Promise<string>
  fetch?: typeof fetch
  meter?: typeof meterAiUsage
  /** A specific IA do Mexerica route; the first one when absent. */
  routeId?: string
  /** An answer that arrived but cannot be used is an error, never a reason to ask another engine. */
  strict?: boolean
  /** The longest answer asked for; the Director's short verdict when absent. */
  maxTokens?: number
  effort?: string
  /** Only providers that do not keep the request, where the route lets us ask for it. */
  zeroRetention?: boolean
  retry?: NonNullable<ForwardInput['retry']>
}

export async function readTeamPlan(teamId: string): Promise<string> {
  if (!ObjectId.isValid(teamId)) return 'free'
  const team = (await teams().findOne(
    { _id: new ObjectId(teamId) },
    { projection: { plan: 1 } },
  )) as { plan?: unknown } | null

  return typeof team?.plan === 'string' && team.plan ? team.plan : 'free'
}

async function readCompletionText(response: Response): Promise<string | null> {
  if (!response.ok) return null
  const json = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: unknown }; finish_reason?: unknown }[]
  } | null
  const choice = json?.choices?.[0]
  const content = choice?.message?.content

  if (typeof content !== 'string' || !content.trim()) return null
  if (typeof choice?.finish_reason === 'string' && choice.finish_reason !== 'stop') return null

  return content
}

/**
 * Pure stateless text completion through IA do Mexerica: zero tools, zero workspace access.
 * Returns null when IA do Mexerica is unavailable or not enabled for this person so the caller
 * can fall back to a verified tool-less runtime.
 */
export async function completeViaMexericaAi(
  scope: Scope,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal,
  overrides: Partial<GatewayClassifyDeps> = {},
): Promise<string | null> {
  const settings = overrides.settings ?? config.mexericaAiGateway
  const route = overrides.routeId
    ? settings.routes.find((entry) => entry.id === overrides.routeId)
    : chatRoutes(settings.routes)[0]

  if (!settings.enabled || !route) return null
  const isAllowed = overrides.allowed ?? mexericaAiAllowed(settings.allowedUsers)

  if (!(await isAllowed(scope.userId))) return null
  const { messages } = buildStableChatMessages({
    staticSystemSegments: [systemPrompt],
    history: [{ role: 'user', content: userPrompt }],
  })
  const response = await forwardChatCompletion({
    settings,
    store: overrides.store ?? mongoAiGatewayStore(),
    caller: {
      userId: scope.userId,
      teamId: scope.teamId,
      plan: await (overrides.plan ?? readTeamPlan)(scope.teamId),
      actorUserId: scope.userId,
    },
    body: {
      model: route.id,
      stream: false,
      max_tokens: overrides.maxTokens ?? MAX_TOKENS,
      messages,
    },
    signal,
    effort: overrides.effort,
    zeroRetention: overrides.zeroRetention,
    retry: overrides.retry,
    ...(overrides.fetch ? { fetch: overrides.fetch } : {}),
    meter: overrides.meter ?? meterAiUsage,
  })

  const text = await readCompletionText(response)

  if (text === null && response.ok && overrides.strict) throw new GatewayUnusableError()

  return text
}

const LOGIN_REQUIRED_ERROR = {
  code: 'berga_runtime_login_required',
  message: 'Sign in to your AI account before running stalled-job diagnostics.',
} as const
const RUNTIME_REQUIRED_ERROR = {
  code: 'berga_runtime_required',
  message: 'Berga needs a connected computer with an AI account to diagnose stalled jobs.',
} as const
const RUNTIME_ERROR_MAP: Record<string, { code: string; message: string }> = {
  runtime_offline: {
    code: 'berga_runtime_offline',
    message: 'The computer running Berga is offline.',
  },
  runtime_login_required: LOGIN_REQUIRED_ERROR,
  runtime_unavailable: RUNTIME_REQUIRED_ERROR,
  runtime_not_installed: RUNTIME_REQUIRED_ERROR,
  runtime_gone: RUNTIME_REQUIRED_ERROR,
}

export const autopilotTimeoutError = () =>
  new AppError(504, 'berga_autopilot_timeout', 'Diagnostic check timed out.')

/** Runs async work under a strict wall-clock budget without starting work after expiry. */
export function raceDeadline<T>(
  work: () => Promise<T>,
  remainingMs: number,
  options: { onTimeout?: () => void; onLateResolve?: (value: T) => void } = {},
): Promise<T> {
  if (remainingMs <= 0) {
    options.onTimeout?.()

    return Promise.reject(autopilotTimeoutError())
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let timedOut = false
  const task = work()

  task.then(
    (value) => {
      if (timedOut) options.onLateResolve?.(value)
    },
    () => {
      /* ignore late rejection after deadline timeout */
    },
  )

  return Promise.race([
    task,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        options.onTimeout?.()
        reject(autopilotTimeoutError())
      }, remainingMs)
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

/** Fires cleanup work and waits at most min(capMs, remainingMs) without exceeding the deadline. */
export async function runBestEffort(
  work: () => Promise<unknown>,
  capMs: number,
  remainingMs: number,
): Promise<void> {
  const cleanup = work().catch(() => {
    /* best-effort cleanup */
  })
  const waitMs = Math.min(capMs, Math.max(0, remainingMs))

  if (waitMs <= 0) return
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    await Promise.race([
      cleanup,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function normalizeRuntimeError(error: unknown): AppError | null {
  if (isRuntimeAuthRequired(error)) {
    return new AppError(409, LOGIN_REQUIRED_ERROR.code, LOGIN_REQUIRED_ERROR.message, undefined, {
      cause: error,
    })
  }
  if (!(error instanceof AppError)) return null
  if (error.code === 'berga_runtime_unsupported') return error
  const mapped =
    RUNTIME_ERROR_MAP[error.code] ??
    (error.code.endsWith('_setup_required') ? RUNTIME_REQUIRED_ERROR : undefined)

  return mapped ? new AppError(409, mapped.code, mapped.message, undefined, { cause: error }) : null
}
