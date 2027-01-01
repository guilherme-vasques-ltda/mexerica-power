// The Boat HTTP API, as far as the driver needs it. A failure says what was asked and the
// provider's code, never its text, which can name the account; the key is only ever a header.
import { setTimeout as sleep } from 'node:timers/promises'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

export const BOAT_API_URL = 'https://boat.dev/api/v1'

export type BoatSandbox = {
  id: string
  state: string
  labels?: Record<string, string>
}

export type BoatClientOptions = {
  apiKey: string
  apiUrl?: string
  fetch?: (url: string, init: RequestInit) => Promise<Response>
  wait?: (ms: number) => Promise<unknown>
}

type Call = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  headers?: Record<string, string>
  /** Asking twice does what asking once does, so a lost answer is asked again. */
  repeatable?: boolean
  timeoutMs?: number
}

const REQUEST_TIMEOUT_MS = 30_000
const TRIES = 5
const RETRY_MS = 1_000
const MAX_RETRY_MS = 15_000

/** What the provider answered, kept for the driver to tell a missing machine from a failure. */
export class BoatError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryable: boolean,
    readonly retryAfterMs?: number,
  ) {
    super(`Boat answered ${String(status)} ${code}`)
  }
}

/** Codes that say nothing ran, so the same call may be sent again. */
const NOT_RUN = new Set([
  'idempotency_in_progress',
  'sandbox_starting',
  'sandbox_restoring',
  'sandbox_resuming',
  'sandbox_stopping',
])

async function failure(response: Response): Promise<BoatError> {
  const body = (await response.json().catch(() => ({}))) as {
    code?: unknown
    error?: { code?: unknown; details?: { retryable?: unknown } } | string
    retryAfterSeconds?: unknown
  }
  const nested = typeof body.error === 'object' ? body.error : undefined
  const named = body.code ?? nested?.code ?? body.error
  const code = typeof named === 'string' && /^\w{1,64}$/u.test(named) ? named : 'unknown'
  const after = Number(response.headers.get('retry-after') ?? body.retryAfterSeconds)

  return new BoatError(
    response.status,
    code,
    NOT_RUN.has(code) || nested?.details?.retryable === true,
    Number.isFinite(after) && after > 0 ? after * 1_000 : undefined,
  )
}

export function boatClient(options: BoatClientOptions) {
  const base = options.apiUrl ?? BOAT_API_URL
  const send = options.fetch ?? fetch
  const wait = options.wait ?? sleep

  async function once<T>(path: string, call: Call): Promise<T> {
    const response = await send(`${base}${path}`, {
      method: call.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.apiKey}`,
        ...(call.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...call.headers,
      },
      ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(call.timeoutMs ?? REQUEST_TIMEOUT_MS),
    })

    if (!response.ok) throw await failure(response)

    // Never the parser's own error, which quotes what was answered.
    return (await response.json().catch(() => {
      throw new BoatError(response.status, 'unreadable_answer', false)
    })) as T
  }

  /** A full limit is never waited for here: the caller decides what to do without a machine. */
  const again = (error: unknown, call: Call) => {
    if (error instanceof BoatError)
      return error.retryable || (call.repeatable === true && error.status >= 500)

    return call.repeatable === true
  }

  return {
    wait,
    call: async <T>(path: string, call: Call = {}): Promise<T> => {
      for (let tries = 1; ; tries += 1)
        try {
          return await once<T>(path, call)
        } catch (error) {
          if (tries >= TRIES || !again(error, call)) throw error
          const asked = error instanceof BoatError ? error.retryAfterMs : undefined

          await wait(Math.min(asked ?? RETRY_MS * 2 ** (tries - 1), MAX_RETRY_MS))
        }
    },
  }
}

export type BoatClient = ReturnType<typeof boatClient>

const FULL = new Set(['limit_reached', 'rate_limited', 'member_limit_reached', 'no_ready_machine'])

/** A failed call in words for whoever asked; the provider's code goes to the server log. */
export function boatUnavailable(what: string, error: unknown): AppError {
  if (error instanceof AppError) return error
  logError('mexerica.boat.failed', error, {
    what,
    ...(error instanceof BoatError ? { status: error.status, code: error.code } : {}),
  })
  if (error instanceof BoatError && FULL.has(error.code))
    return new AppError(
      503,
      'box_capacity',
      'No cloud computer is free right now. Try again in a few minutes.',
    )

  return new AppError(503, 'box_unavailable', `${what}. Try again in a few minutes.`)
}
