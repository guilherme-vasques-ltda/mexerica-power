import type { Destination, ReviewedRemote } from './manifest'

/** One mediated request. The transport never chooses the address: the mediator fills it from the approved list. */
export type RemoteRequest = {
  destination: Pick<Destination, 'host' | 'port' | 'path'>
  body: Record<string, unknown>
  timeoutMs: number
  maxResponseBytes: number
  /** Always "error": a redirect is reported back, never followed. */
  redirect: 'error'
  signal: AbortSignal
}
export type RemoteResponse = { status: number; location?: string; body: unknown }

/** The only seam to the outside. This slice ships a simulated one; a real one needs the Captain's decision. */
export type RemoteTransport = {
  send(request: RemoteRequest): Promise<RemoteResponse>
}

export const REMOTE_CALL_LIMITS = {
  requestBytes: 8 * 1024,
  responseBytes: 32 * 1024,
  timeoutMs: 10_000,
} as const

export type RemoteFailure =
  | 'unavailable'
  | 'not_approved'
  | 'invalid_input'
  | 'redirect_blocked'
  | 'too_large'
  | 'timeout'
  | 'error'
export type RemoteOutcome = { ok: true; data: unknown } | { ok: false; reason: RemoteFailure }

export type MediatorDeps = {
  /** No transport means no remote plugin is available; nothing is ever called. */
  transport?: RemoteTransport
  /** What this team approved; another team's approval never counts. */
  approved: (teamId: string, pluginId: string) => ReviewedRemote | undefined
  timeoutMs?: number
}

export type Availability = { available: true } | { available: false; reason: 'no_transport' }

const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value ?? null))

/** Only an approved destination listed exactly in the approved package is reachable, with enumerated fields only. */
export function createRemoteMediator(deps: MediatorDeps) {
  const availability = (): Availability =>
    deps.transport ? { available: true } : { available: false, reason: 'no_transport' }

  async function call(
    teamId: string,
    pluginId: string,
    tool: string,
    input: unknown,
  ): Promise<RemoteOutcome> {
    const { transport } = deps

    if (!transport) return { ok: false, reason: 'unavailable' }
    const approved = deps.approved(teamId, pluginId)
    const binding = approved?.bindings.find((b) => b.tool === tool)
    const target = approved?.destinations.find((d) => d.id === binding?.destination)

    if (!approved || !binding || !target) return { ok: false, reason: 'not_approved' }
    if (!input || typeof input !== 'object' || Array.isArray(input))
      return { ok: false, reason: 'invalid_input' }
    const given = Object.keys(input)

    if (given.some((key) => !(key in binding.fields))) return { ok: false, reason: 'invalid_input' }
    const body = Object.fromEntries(
      given.map((key) => [key, (input as Record<string, unknown>)[key]]),
    )

    if (sizeOf(body) > REMOTE_CALL_LIMITS.requestBytes) return { ok: false, reason: 'too_large' }
    const timeoutMs = Math.min(
      deps.timeoutMs ?? REMOTE_CALL_LIMITS.timeoutMs,
      REMOTE_CALL_LIMITS.timeoutMs,
    )
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => {
          abort.abort()
          resolve('timeout')
        }, timeoutMs)
      })
      const response = await Promise.race([
        transport.send({
          destination: { host: target.host, port: target.port, path: target.path },
          body,
          timeoutMs,
          maxResponseBytes: REMOTE_CALL_LIMITS.responseBytes,
          redirect: 'error',
          signal: abort.signal,
        }),
        timedOut,
      ])

      if (response === 'timeout') return { ok: false, reason: 'timeout' }
      if (response.status >= 300 && response.status < 400)
        return { ok: false, reason: 'redirect_blocked' }
      if (response.location) return { ok: false, reason: 'redirect_blocked' }
      if (response.status < 200 || response.status >= 300) return { ok: false, reason: 'error' }
      if (sizeOf(response.body) > REMOTE_CALL_LIMITS.responseBytes)
        return { ok: false, reason: 'too_large' }

      return { ok: true, data: response.body }
    } catch {
      return { ok: false, reason: 'error' }
    } finally {
      clearTimeout(timer)
    }
  }

  return { call, availability }
}

export type RemoteMediator = ReturnType<typeof createRemoteMediator>

export type SimulatedHandler = (
  request: Omit<RemoteRequest, 'signal'>,
) => RemoteResponse | Promise<RemoteResponse>

/** A fictitious transport for tests and examples. It answers from a function and touches no network. */
export function createSimulatedTransport(handler: SimulatedHandler) {
  const calls: Omit<RemoteRequest, 'signal'>[] = []
  const transport: RemoteTransport = {
    async send({ signal: _signal, ...request }) {
      calls.push(request)

      return handler(request)
    },
  }

  return { transport, calls }
}
