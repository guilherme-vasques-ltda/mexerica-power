// A stand-in for the Boat API, for tests: the same routes, states and error bodies, in memory.
// `lose` drops the answer of a call that did run, which is how a second machine would be born.
import type { FakeProviderServer } from '../driver-contract'
import type { CloudMachineState } from '../types'

type Command = { command: string; env: Record<string, string>; detached: boolean }

type FakeSandbox = {
  id: string
  state: string
  labels: Record<string, string>
  order: Record<string, unknown>
  ttlSeconds: number
  hostRunning: boolean
  commands: Command[]
}

const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz'
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers })
const refuse = (status: number, code: string, details: Record<string, unknown> = {}) =>
  json(status, {
    ok: false,
    type: 'sandbox.error',
    code,
    message: 'account owner@example.test',
    error: { code, status, details },
  })

export function fakeBoatApi(
  apiKey = 'boat_test',
  /** Told of every host started, with what it was given, as the computer joining would be. */
  hostStarted: (env: Record<string, string>, sandboxId: string) => void = () => undefined,
  /** Runs a command that is waited for and answers what it wrote; throwing, it failed. */
  step: (sandboxId: string, command: string, env: Record<string, string>) => string = () => '',
) {
  const sandboxes = new Map<string, FakeSandbox>()
  const orders = new Map<string, { body: string; id: string }>()
  const faults: { match: string; respond: () => Response }[] = []
  const lost: string[] = []
  const calls: string[] = []
  let starts = 0
  let setupExit = 0
  let filters = true

  const view = ({ id, state, labels, ttlSeconds }: FakeSandbox) => ({
    id,
    state,
    labels,
    ttlSeconds,
  })

  function create(request: RequestInit, body: string) {
    const key = new Headers(request.headers).get('idempotency-key')
    const known = key ? orders.get(key) : undefined

    if (known && known.body !== body) return refuse(409, 'idempotency_key_reused')
    const before = known && sandboxes.get(known.id)

    if (before) return json(202, { ok: true, sandbox: view(before) })
    starts += 1
    const order = JSON.parse(body) as Record<string, unknown>
    const suffix = String(starts)
      .padStart(8, '0')
      .replaceAll(/\d/gu, (digit) => ALPHABET.charAt(Number(digit)))
    const sandbox: FakeSandbox = {
      id: `bx_${suffix}`,
      state: 'provisioning',
      labels: (order.labels ?? {}) as Record<string, string>,
      order,
      ttlSeconds: order.ttlSeconds as number,
      hostRunning: false,
      commands: [],
    }

    sandboxes.set(sandbox.id, sandbox)
    if (key) orders.set(key, { body, id: sandbox.id })

    return json(202, { ok: true, sandbox: view(sandbox) })
  }

  function list(query: URLSearchParams) {
    const [name = '', value] = (query.get('label') ?? '').split('=')
    const all = [...sandboxes.values()].filter((one) => !filters || one.labels[name] === value)
    const from = Number(query.get('cursor') ?? 0)
    const page = all.slice(from, from + 2)
    const hasMore = from + 2 < all.length

    return json(200, {
      ok: true,
      sandboxes: page.map(view),
      pageInfo: { hasMore, nextCursor: hasMore ? String(from + 2) : null },
    })
  }

  function command(sandbox: FakeSandbox, body: string) {
    if (!['ready', 'idle', 'running'].includes(sandbox.state))
      return refuse(409, 'machine_not_running')
    const { command: line, env = {}, detached = false } = JSON.parse(body) as Partial<Command>

    sandbox.commands.push({ command: line ?? '', env, detached })
    if (!detached)
      try {
        const stdout = step(sandbox.id, line ?? '', env)

        return json(200, { ok: true, exitCode: setupExit, timedOut: false, stdout })
      } catch {
        return json(200, { ok: true, exitCode: 1, timedOut: false, stdout: '' })
      }
    sandbox.hostRunning = true
    hostStarted(env, sandbox.id)

    return json(202, { ok: true, processId: 1 })
  }

  /** Each read moves a machine one step on, as time does at the provider. */
  function advance(sandbox: FakeSandbox) {
    if (sandbox.state === 'provisioning') sandbox.state = 'ready'
    else if (sandbox.state === 'archiving') sandbox.state = 'archived'
  }

  function answer(method: string, url: URL, request: RequestInit): Response {
    const body = typeof request.body === 'string' ? request.body : ''
    const [, , , , id, action] = url.pathname.split('/')

    if (!id) return method === 'POST' ? create(request, body) : list(url.searchParams)
    const sandbox = sandboxes.get(id)

    if (!sandbox) return refuse(404, 'not_found')
    if (action === 'commands') return command(sandbox, body)
    if (action === 'stop') {
      if (sandbox.state !== 'archived') sandbox.state = 'archiving'
      sandbox.hostRunning = false
    } else if (action === 'resume') {
      if (sandbox.state !== 'archived' && sandbox.state !== 'error')
        return refuse(409, 'sandbox_stopping', { retryable: true })
      sandbox.state = 'provisioning'
      starts += 1
    } else if (method === 'DELETE') {
      if (new Headers(request.headers).get('x-ascii-confirm-delete') !== id)
        return refuse(409, 'confirm_delete_mismatch')
      sandboxes.delete(id)
    } else if (method === 'PATCH') {
      sandbox.ttlSeconds = (JSON.parse(body) as { ttlSeconds: number }).ttlSeconds
    } else {
      const seen = json(200, { ok: true, sandbox: view(sandbox) })

      advance(sandbox)

      return seen
    }

    return json(202, { ok: true, sandbox: view(sandbox) })
  }

  async function fetch(address: string, request: RequestInit): Promise<Response> {
    const url = new URL(address)
    const method = request.method ?? 'GET'
    const call = `${method} ${url.pathname.replace('/api/v1', '')}`

    calls.push(call)
    if (new Headers(request.headers).get('authorization') !== `Bearer ${apiKey}`)
      return refuse(401, 'unauthorized')
    const fault = faults.findIndex(({ match }) => call.startsWith(match))

    if (fault !== -1) return faults.splice(fault, 1)[0]!.respond()
    const response = answer(method, url, request)
    const dropped = lost.findIndex((match) => call.startsWith(match))

    if (dropped === -1) return response
    lost.splice(dropped, 1)
    throw new TypeError('connection reset')
  }

  const server: FakeProviderServer = {
    machineState: (id) => {
      const state = sandboxes.get(id)?.state

      if (!state) return undefined
      const stopped = ['archived', 'archiving', 'error'].includes(state)

      return (stopped ? 'paused' : 'running') satisfies CloudMachineState
    },
    hostRunning: (id) => sandboxes.get(id)?.hostRunning ?? false,
  }

  return {
    fetch,
    server,
    sandboxes,
    calls,
    starts: () => starts,
    fail: (match: string, status: number, code: string, details?: Record<string, unknown>) =>
      faults.push({ match, respond: () => refuse(status, code, details) }),
    lose: (match: string) => lost.push(match),
    garble: (match: string) =>
      faults.push({ match, respond: () => new Response('owner@example.test') }),
    forgetOrders: () => {
      orders.clear()
    },
    ignoreFilters: () => {
      filters = false
    },
    failSetup: (exit: number) => {
      setupExit = exit
    },
  }
}
