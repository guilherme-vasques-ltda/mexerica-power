import { randomUUID } from 'node:crypto'

import { logEvent } from '@/lib/observability'
import { withRedis } from '@/lib/redis'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { reflectionPrompt } from './reflection-copy'

import type { LocalExecDevice, LocalExecTurn } from '@/lib/agent/tools-skilled/local-tools'
import type Redis from 'ioredis'

const MAX_JUSTIFICATION_CHARS = 200

export function cleanJustification(raw: string | undefined): string {
  if (typeof raw !== 'string') return ''

  return raw
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_JUSTIFICATION_CHARS)
}

const GENERIC =
  /\b(?:ok(?:ay)?|yes|yep|sure|sim|confirmed|confirmado|proceed|pode (?:ir|seguir|continuar)|go ahead|approved|aprovo)\b/giu

export function isSubstantiveJustification(raw: string | undefined): boolean {
  const useful =
    cleanJustification(raw).normalize('NFKC').replace(GENERIC, '').match(/\p{L}/gu) ?? []

  return useful.length >= 25 && new Set(useful.map((char) => char.toLowerCase())).size >= 5
}

type ReflectionDecision =
  { outcome: 'prompt'; receipt: string } | { outcome: 'generic' | 'allow' | 'ask' }
type ReflectionRequest = {
  scope: { teamId: string; sessionId: string; userId: string; turnKey: string }
  deviceId: string
  command: string
  justification?: string
  receipt?: string
}

export type ReflectionTurn = LocalExecTurn & {
  turnKey?: string
  locale?: string
  allowReflection?: boolean
  /** A person typed this turn; another conversation or an event started it otherwise. */
  human?: boolean
}

export type ReflectionAttempt = { canRetry: boolean; submitted?: string; offered?: string }

const RETRY_WINDOW_MS = 2 * 60_000
const TURN_MARKER_MS = 3 * 60 * 60_000
const DECIDE = `
local current = redis.call('GET', KEYS[1])
if not current then
  if ARGV[5] ~= '' then return 'ask' end
  redis.call('SET', KEYS[1], ARGV[1] .. ':' .. ARGV[6], 'PX', ARGV[4])
  return 'prompt'
end
if current == 'spent' then return 'ask' end
local left = redis.call('PTTL', KEYS[1])
redis.call('SET', KEYS[1], 'spent', 'KEEPTTL')
if current ~= ARGV[1] .. ':' .. ARGV[5] or left <= tonumber(ARGV[4]) - tonumber(ARGV[3]) then return 'ask' end
if ARGV[2] == 'yes' then return 'allow' end
return 'generic'
`

const signature = (fields: string[]) => sha256Hex(JSON.stringify(fields))

function safeReceipt(receipt: string | undefined): string {
  if (!receipt) return ''

  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(receipt) ? receipt : 'invalid'
}

export async function decideReflection(
  redis: Pick<Redis, 'eval'>,
  input: ReflectionRequest,
  retryWindowMs = RETRY_WINDOW_MS,
): Promise<ReflectionDecision> {
  const { teamId, sessionId, userId, turnKey } = input.scope
  const offered = randomUUID()
  const result = await redis.eval(
    DECIDE,
    1,
    `command-reflection:${signature([teamId, sessionId, userId, turnKey])}`,
    signature([input.deviceId, input.command]),
    isSubstantiveJustification(input.justification) ? 'yes' : 'no',
    retryWindowMs,
    TURN_MARKER_MS,
    safeReceipt(input.receipt),
    offered,
  )

  if (result === 'prompt') return { outcome: result, receipt: offered }
  if (result === 'allow' || result === 'generic') return { outcome: result }

  return { outcome: 'ask' }
}

export async function commandReflection(input: ReflectionRequest): Promise<ReflectionDecision> {
  const result = await withRedis((redis) => decideReflection(redis, input))

  if (result === null) {
    logEvent('info', 'agent.command_guard.reflect_fallback', { source: 'computer_tool' })

    return { outcome: 'ask' }
  }

  if (result.outcome !== 'ask') {
    const event = {
      prompt: 'reflect_prompted',
      generic: 'reflect_rejected_generic',
      allow: 'reflect_accepted',
    }[result.outcome]

    logEvent('info', `agent.command_guard.${event}`, { source: 'computer_tool' })
  }

  return result
}

export async function tryCommandReflection(
  turn: ReflectionTurn,
  device: LocalExecDevice,
  command: string,
  justification: string | undefined,
  attempt: ReflectionAttempt,
  reflect: typeof commandReflection | undefined,
): Promise<string | null | undefined> {
  if (!turn.turnKey || turn.origin !== 'user' || turn.allowReflection !== true) return
  const result = await reflect?.({
    scope: { ...turn, turnKey: turn.turnKey },
    deviceId: device.deviceId,
    command,
    ...(justification === undefined ? {} : { justification }),
    ...(attempt.submitted === undefined ? {} : { receipt: attempt.submitted }),
  }).catch(() => null)

  if (result?.outcome === 'allow') return null
  if (result?.outcome === 'prompt') {
    attempt.offered = result.receipt

    return reflectionPrompt(turn.locale)
  }
}
