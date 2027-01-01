// Cloud machines on Boat, on this server's own account. A machine is ordered with none of the
// account's secrets, closed to connections from outside, and with a stop time of its own, so it
// turns off even when this server is away. Stopping keeps the disk; starting again brings it back.
import { AppError } from '@/lib/errors'

import { BoatError, boatClient, boatUnavailable } from './client'

import type { BoxDriver, CloudMachineState, HostStart, ListedCloudMachine } from '../types'
import type { BoatClient, BoatClientOptions, BoatSandbox } from './client'

export const BOAT_PROVIDER = 'boat'

const SERVER_LABEL = 'mexerica-server'
const REQUEST_LABEL = 'mexerica-request'
const SIZES = ['small', 'default', 'large', 'xlarge']
const DEFAULT_SIZE = 'small'
/** The machine stops by itself after this long, unless it is asked otherwise or extended. */
const STOP_AFTER_SEC = 30 * 60

/** How long a machine may take to start, or to save its disk and stop. */
const SETTLE_TRIES = 150
const SETTLE_WAIT_MS = 2_000
/** The provider ends a command it waits for after ten minutes. */
const STEP_TIMEOUT_SEC = 540
const PAGE = 200

export type BoatDriverOptions = BoatClientOptions & {
  /** Tells this server's machines from any other's on the same account. */
  serverId: string
}

const READY = new Set(['ready', 'idle', 'running'])
const STARTING = new Set(['init', 'provisioning', 'provisioned', 'cloning'])

/** `error` keeps its disk and may be started again, so it counts as stopped. */
export function boatState(state: string): CloudMachineState {
  if (READY.has(state) || STARTING.has(state)) return 'running'

  return state === 'cancelled' ? 'gone' : 'paused'
}

const path = (machineId: string) => `/sandboxes/${encodeURIComponent(machineId)}`
const missing = (error: unknown) => error instanceof BoatError && error.status === 404

async function read(client: BoatClient, machineId: string): Promise<BoatSandbox | null> {
  try {
    const { sandbox } = await client.call<{ sandbox: BoatSandbox }>(path(machineId), {
      repeatable: true,
    })

    return sandbox
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

/** Waits until the machine is in one of `states`; one that failed or went away throws. */
async function settle(client: BoatClient, machineId: string, states: ReadonlySet<string>) {
  for (let tries = 0; tries < SETTLE_TRIES; tries += 1) {
    const state = (await read(client, machineId))?.state ?? 'cancelled'

    if (states.has(state)) return
    if (state === 'error' || state === 'cancelled') throw new Error(`The machine is ${state}`)
    await client.wait(SETTLE_WAIT_MS)
  }
  throw new Error('The machine did not settle in time')
}

async function runStep(client: BoatClient, machineId: string, step: HostStart): Promise<string> {
  const { exitCode, timedOut, stdout } = await client.call<{
    exitCode: number | null
    timedOut: boolean
    stdout?: string
  }>(`${path(machineId)}/commands`, {
    method: 'POST',
    body: { command: step.command, env: step.envs, timeoutSeconds: STEP_TIMEOUT_SEC },
    timeoutMs: (STEP_TIMEOUT_SEC + 30) * 1_000,
  })

  if (timedOut || exitCode !== 0) throw new Error(`The command ended with ${String(exitCode)}`)

  return stdout ?? ''
}

const startHost = (client: BoatClient, machineId: string, host: HostStart) =>
  client.call(`${path(machineId)}/commands`, {
    method: 'POST',
    body: { command: host.command, env: host.envs, detached: true },
  })

async function destroy(client: BoatClient, machineId: string): Promise<boolean> {
  try {
    await client.call(path(machineId), {
      method: 'DELETE',
      headers: { 'x-ascii-confirm-delete': machineId },
      repeatable: true,
    })
  } catch (error) {
    if (!missing(error)) throw error
  }

  return true
}

/** Brings the machine up from whatever state it is in, and waits until it takes commands. */
async function turnOn(client: BoatClient, machineId: string, ttlSeconds: number) {
  const state = (await read(client, machineId))?.state

  if (!state || state === 'cancelled')
    throw new AppError(410, 'box_gone', 'This computer no longer exists.')
  if (state === 'archiving') await settle(client, machineId, new Set(['archived']))
  if (boatState(state) === 'paused')
    await client.call(`${path(machineId)}/resume`, { method: 'POST', body: { ttlSeconds } })
  await settle(client, machineId, READY)
}

async function listOwn(client: BoatClient, serverId: string): Promise<ListedCloudMachine[]> {
  const found: ListedCloudMachine[] = []
  const label = encodeURIComponent(`${SERVER_LABEL}=${serverId}`)
  let cursor = ''

  for (;;) {
    const { sandboxes, pageInfo } = await client.call<{
      sandboxes: BoatSandbox[]
      pageInfo: { hasMore: boolean; nextCursor?: string | null }
    }>(`/sandboxes?limit=${String(PAGE)}&label=${label}${cursor}`, { repeatable: true })

    for (const { id, state, labels } of sandboxes)
      // Read again here: nothing of another server is ever acted on, whatever the filter did.
      if (labels?.[SERVER_LABEL] === serverId)
        found.push({
          machineId: id,
          state: boatState(state),
          ...(labels[REQUEST_LABEL] ? { requestId: labels[REQUEST_LABEL] } : {}),
        })
    if (!pageInfo.hasMore || !pageInfo.nextCursor) return found
    cursor = `&cursor=${encodeURIComponent(pageInfo.nextCursor)}`
  }
}

async function order(
  client: BoatClient,
  serverId: string,
  requestId: string,
  size: string,
  ttlSeconds: number,
): Promise<string> {
  const { sandbox } = await client.call<{ sandbox: BoatSandbox }>('/sandboxes', {
    method: 'POST',
    headers: { 'idempotency-key': `${serverId}:${requestId}` },
    repeatable: true,
    body: {
      name: `mexerica-${requestId.slice(0, 8)}`,
      type: size,
      ttlSeconds,
      noEnv: true,
      monitoring: false,
      requireDiskRetention: true,
      network: { inbound: 'boat-only' },
      labels: { [SERVER_LABEL]: serverId, [REQUEST_LABEL]: requestId },
    },
  })

  return sandbox.id
}

/** One call at a time per order: the caller makes sure of it, as two could both find nothing. */
export function boatDriver(options: BoatDriverOptions): BoxDriver {
  const client = boatClient(options)
  const { serverId } = options
  const attempt = async <T>(what: string, run: () => Promise<T>): Promise<T> =>
    run().catch((error: unknown) => {
      throw boatUnavailable(what, error)
    })

  return {
    provider: BOAT_PROVIDER,
    ephemeral: false,
    macos: false,
    desktop: true,
    serverOnly: true,
    create: ({
      requestId = crypto.randomUUID(),
      size = DEFAULT_SIZE,
      stopAfterSeconds = STOP_AFTER_SEC,
      ordered,
      setup,
      host,
    }) =>
      attempt('Could not create the computer', async () => {
        if (!SIZES.includes(size))
          throw new AppError(400, 'box_size', 'This computer size does not exist.')
        // The provider forgets an order's key after a day, and its machine may hold work by then.
        const before = (await listOwn(client, serverId)).find((one) => one.requestId === requestId)
        const machineId =
          before?.machineId ?? (await order(client, serverId, requestId, size, stopAfterSeconds))

        try {
          await ordered?.(machineId)
          await turnOn(client, machineId, stopAfterSeconds)
          if (setup) await runStep(client, machineId, setup)
          await startHost(client, machineId, host)
        } catch (error) {
          // Only a machine born here is removed; one that cannot be now is found by listOwn.
          if (!before)
            await destroy(client, machineId).catch((failed: unknown) =>
              boatUnavailable('Could not remove an unfinished computer', failed),
            )
          throw error
        }

        return { machineId }
      }),
    pause: ({ machineId }) =>
      attempt('Could not stop the computer', async () => {
        await client.call(`${path(machineId)}/stop`, { method: 'POST', repeatable: true })
        await settle(client, machineId, new Set(['archived']))
      }),
    resume: ({ machineId }, host, stopAfterSeconds = STOP_AFTER_SEC) =>
      attempt('Could not start the computer', async () => {
        await turnOn(client, machineId, stopAfterSeconds)
        await startHost(client, machineId, host)
      }),
    destroy: ({ machineId }) =>
      attempt('Could not delete the computer', () => destroy(client, machineId)),
    state: ({ machineId }) =>
      attempt('Could not read the computer', async () =>
        boatState((await read(client, machineId))?.state ?? 'cancelled'),
      ),
    run: ({ machineId }, step) =>
      attempt('Could not work on the computer', () => runStep(client, machineId, step)),
    listOwn: () => attempt('Could not list the computers', () => listOwn(client, serverId)),
    extend: ({ machineId }, until) =>
      attempt('Could not keep the computer on', async () => {
        const ttlSeconds = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1_000))

        await client.call(path(machineId), {
          method: 'PATCH',
          repeatable: true,
          body: { ttlSeconds, extendOnly: true },
        })
      }),
  }
}
