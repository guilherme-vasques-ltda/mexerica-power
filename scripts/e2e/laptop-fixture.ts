import { createHash, randomUUID } from 'node:crypto'

import { makeBox, me } from './box-scenarios.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

export const LAPTOP = 'E2E laptop'

const GIB = 1024 ** 3

/** The warning above an open conversation whose computer's disk is almost full, while another
 *  computer has room for it. */
export const diskPressure = (page: Page, computer: string, percent: number) =>
  page.getByRole('region', {
    name: `Pressure on ${computer}: Disk ${String(percent)}%`,
    exact: true,
  })

/** A signed-in computer, online until the returned cleanup function is called. */
export async function laptopOnline(
  stack: Stack,
  {
    diskPercent,
    oomKilledAt,
    client,
    app,
    box,
    cliVersion,
    restoreFails,
    busy,
    agentInstances,
    instances,
    heard,
    owner = { token: stack.token, deviceId: 'e2e-laptop', label: LAPTOP },
  }: {
    diskPercent?: number
    /** When the host saw the kernel's OOM kill count rise (#4345); sent with each reading. */
    oomKilledAt?: string
    client?: string
    /** Without `update`, a computer that is behind with nothing staged to install. */
    app?: { version: string; update?: { version: string; ready: boolean } }
    /** A running Box of this person's, by label; with `ownerId`, a teammate's Box shared with them. */
    box?: string | { label: string; ownerId: string }
    /** The CLI the host says it runs, as `nuphos agent` reports it. */
    cliVersion?: string
    /** The runtime reports an active turn when queried by a pre-#4011 backend. */
    busy?: boolean
    /** Answer every ACP request after `initialize` as a runtime that cannot restore (#3371). */
    restoreFails?: boolean
    /** The host adds agents of its own, as Desktop 0.125.0 and later do. */
    agentInstances?: boolean
    /** The agents the host says it has added, each signed in. */
    instances?: { provider: string; label: string }[]
    /** Every message the computer is sent, for checking what reached it. */
    heard?: string[]
    owner?: { token: string; deviceId: string; label: string }
  } = {},
): Promise<() => void> {
  const { deviceId, authorization, remove } = box
    ? await boxRegistered(stack, box)
    : await laptopRegistered(stack, owner)
  const tunnel = new WebSocket(
    `${stack.apiUrl.replace(/^http/, 'ws')}/agent/devices/${deviceId}/runtime-tunnel`,
    {
      headers: { authorization, ...(client ? { 'x-atlas-client': client } : {}) },
    } as unknown as string[],
  )

  tunnel.addEventListener('message', (event: MessageEvent) => {
    tunnel.send(JSON.stringify({ t: 'pong' }))
    heard?.push(String(event.data))
    if (restoreFails) answerAsOldRuntime(tunnel, String(event.data))
    if (busy) answerAsBusyRuntime(tunnel, String(event.data))
  })
  await new Promise((opened, failed) => {
    tunnel.addEventListener('open', opened)
    tunnel.addEventListener('error', failed)
  })
  tunnel.send(
    JSON.stringify({
      t: 'status',
      status: {
        localMetrics: diskPercent !== undefined,
        app,
        cliVersion,
        agentInstances,
        instances: instances?.map((instance) => ({
          ...instance,
          instanceId: randomUUID(),
          state: 'ready',
          cli: { installed: true, loggedIn: true },
        })),
        agents: { 'claude-code': { cli: { installed: true, loggedIn: true } } },
      },
    }),
  )
  if (diskPercent === undefined)
    return () => {
      tunnel.close()
      remove?.()
    }
  const report = () =>
    tunnel.send(
      JSON.stringify({
        t: 'metrics',
        metrics: {
          sampledAt: new Date().toISOString(),
          cpuPercent: 12,
          memory: { used: 6 * GIB, total: 16 * GIB },
          disk: { used: diskPercent * GIB, total: 100 * GIB },
          ...(oomKilledAt ? { oomKilledAt } : {}),
        },
      }),
    )
  // A reading counts as live for 12 seconds.
  const reporting = setInterval(report, 4_000)

  report()

  return () => {
    clearInterval(reporting)
    tunnel.close()
    remove?.()
  }
}

async function laptopRegistered(
  stack: Stack,
  owner: { token: string; deviceId: string; label: string },
) {
  const authorization = `Bearer ${owner.token}`
  const registered = await fetch(`${stack.apiUrl}/agent/devices`, {
    method: 'PUT',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({
      deviceId: owner.deviceId,
      label: owner.label,
      platform: 'darwin',
      allowLocalExec: true,
    }),
  })

  if (!registered.ok) throw new Error(`Registering the laptop answered ${registered.status}`)

  return { deviceId: owner.deviceId, authorization, remove: undefined }
}

/** A running Box, as box-scenarios makes one; `remove` takes it away again. A teammate's is
 *  shared with this person, who may use it but not manage it. */
async function boxRegistered(stack: Stack, box: string | { label: string; ownerId: string }) {
  const { label, ownerId } = typeof box === 'string' ? { label: box, ownerId: undefined } : box
  const credential = `nbx_e2e_${randomUUID()}`
  const { deviceId, remove } = await makeBox(stack, {
    label,
    credentialHash: createHash('sha256').update(credential).digest('base64url'),
    ...(ownerId
      ? {
          userId: ownerId,
          access: [
            {
              teamId: stack.teamId,
              everyone: false,
              userIds: [await me(stack)],
              managerIds: [],
            },
          ],
        }
      : {}),
  })

  return { deviceId, authorization: `Bearer ${credential}`, remove }
}

/** A stand-in computer that lists no agents yet; returns its tunnel, which the caller closes. */
export async function idleComputer(stack: Stack, deviceId: string, label: string) {
  const { authorization } = await laptopRegistered(stack, { token: stack.token, deviceId, label })
  const host = new WebSocket(
    `${stack.apiUrl.replace(/^http/, 'ws')}/agent/devices/${deviceId}/runtime-tunnel`,
    { headers: { authorization } } as unknown as string[],
  )

  host.addEventListener('message', (event) => {
    if (String(event.data).includes('"ping"')) host.send(JSON.stringify({ t: 'pong' }))
  })
  await new Promise((opened, failed) => {
    host.addEventListener('open', opened)
    host.addEventListener('error', failed)
  })
  host.send(JSON.stringify({ t: 'status', status: { agentInstances: true, agents: {} } }))

  return host
}

export const RESTORE_FAILED = 'Could not restore the saved session; it is kept for the next attempt'

// How a runtime without #3373 answered once it could not restore the saved session (#3371).
function answerAsOldRuntime(tunnel: WebSocket, raw: string) {
  const frame = JSON.parse(raw) as { t: string; s?: string; d?: string }
  const reply = (d: unknown) =>
    tunnel.send(JSON.stringify({ t: 'data', s: frame.s, d: JSON.stringify(d) }))

  if (frame.t === 'open') tunnel.send(JSON.stringify({ t: 'opened', s: frame.s }))
  if (frame.t !== 'data' || !frame.d) return
  const request = JSON.parse(frame.d) as { id?: number; method?: string }

  if (request.id === undefined || !request.method) return
  if (request.method === 'initialize')
    reply({
      jsonrpc: '2.0',
      id: request.id,
      result: {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          _meta: { 'dev.openab/permissionRelay': true, 'dev.openab/sessionAuthority': 2 },
        },
        authMethods: [],
      },
    })
  else reply({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: RESTORE_FAILED } })
}

/** A mid-turn runtime: lets the cache-clear scenario exercise the old busy refusal. */
function answerAsBusyRuntime(tunnel: WebSocket, raw: string) {
  const frame = JSON.parse(raw) as { t: string; s?: string; d?: string }

  if (frame.t === 'open') tunnel.send(JSON.stringify({ t: 'opened', s: frame.s }))
  if (frame.t !== 'data' || !frame.d) return
  const request = JSON.parse(frame.d) as { id?: number; method?: string }

  if (request.id === undefined) return
  const result =
    request.method === 'initialize'
      ? { protocolVersion: 1, agentCapabilities: {}, authMethods: [] }
      : { sessions: [{ state: 'active' }] }

  tunnel.send(
    JSON.stringify({
      t: 'data',
      s: frame.s,
      d: JSON.stringify({ jsonrpc: '2.0', id: request.id, result }),
    }),
  )
}
