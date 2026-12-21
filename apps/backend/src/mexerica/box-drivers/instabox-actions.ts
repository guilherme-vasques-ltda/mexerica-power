// The actions a Box on instabox has beyond stop, start and delete: snapshots of its own machine,
// putting its disks back to one, and a new size while it is stopped. Snapshots go through the
// SDK; restore and resize, which this SDK version lacks, through the routes instabox documents.
// A snapshot of another machine on the same account is never listed, deleted or restored.
import { randomUUID } from 'node:crypto'

import { DEFAULT_API_URL, InstaboxError, Sandbox } from '@insforge/instabox-sdk'

import { AppError } from '@/lib/errors'

import type { BoxDriverAction, BoxSnapshot } from './types'
import type { ConnectionOptions, Snapshot } from '@insforge/instabox-sdk'

/** What a Box on instabox can do, as the device list announces it. */
export const INSTABOX_ACTIONS: BoxDriverAction[] = [
  'pause',
  'resume',
  'snapshot',
  'list_snapshots',
  'delete_snapshot',
  'restore',
  'resize',
]

const view = (snapshot: Snapshot): BoxSnapshot => ({
  snapshotId: snapshot.id,
  name: snapshot.name,
  createdAt: snapshot.createdAt,
})

async function send(conn: ConnectionOptions, method: string, path: string, body: object) {
  const response = await (conn.fetch ?? fetch)(`${conn.apiUrl ?? DEFAULT_API_URL}${path}`, {
    method,
    headers: {
      'X-API-Key': conn.apiKey ?? '',
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(conn.requestTimeoutMs ?? 15_000),
  })

  if (!response.ok)
    throw new InstaboxError(`instabox answered ${String(response.status)}`, {
      status: response.status,
    })
}

const machinePath = (sandboxId: string) => `/v1/machines/${encodeURIComponent(sandboxId)}`

export async function snapshotMachine(
  conn: ConnectionOptions,
  sandboxId: string,
  name: string,
): Promise<BoxSnapshot> {
  const sandbox = await Sandbox.connect(sandboxId, { ...conn, resume: false })

  return view(await sandbox.createSnapshot({ name }))
}

export async function listMachineSnapshots(
  conn: ConnectionOptions,
  sandboxId: string,
): Promise<BoxSnapshot[]> {
  return (await Sandbox.listSnapshots(conn))
    .filter((snapshot) => snapshot.sourceMachineId === sandboxId)
    .map(view)
}

export async function requireOwnSnapshot(
  conn: ConnectionOptions,
  sandboxId: string,
  snapshotId: string,
) {
  const snapshot = await Sandbox.getSnapshot(snapshotId, conn).catch((error: unknown) => {
    if (error instanceof InstaboxError && error.status === 404) return null
    throw error
  })

  if (snapshot?.sourceMachineId !== sandboxId)
    throw new AppError(404, 'not_found', 'This Box has no such snapshot. See list_snapshots.')
}

export async function deleteMachineSnapshot(
  conn: ConnectionOptions,
  sandboxId: string,
  snapshotId: string,
): Promise<void> {
  await requireOwnSnapshot(conn, sandboxId, snapshotId)
  await Sandbox.deleteSnapshot(snapshotId, conn)
}

export async function restoreMachine(
  conn: ConnectionOptions,
  sandboxId: string,
  snapshotId: string,
): Promise<void> {
  await requireOwnSnapshot(conn, sandboxId, snapshotId)
  await send(conn, 'POST', `${machinePath(sandboxId)}/restore`, { snapshotId })
}

/**
 * Shuts the machine down (its processes end, its disks stay), the state instabox resizes in; a
 * paused machine is started and shut down, as instabox documents.
 */
export async function shutDownMachine(conn: ConnectionOptions, sandboxId: string): Promise<void> {
  const sandbox = await Sandbox.connect(sandboxId, { ...conn, resume: false })

  if ((await sandbox.getInfo()).state !== 'stopped') await sandbox.stop()
}

/** The vCPUs the machine has now, as instabox reports them; undefined when it does not say. */
export async function machineVcpus(
  conn: ConnectionOptions,
  sandboxId: string,
): Promise<number | undefined> {
  const sandbox = await Sandbox.connect(sandboxId, { ...conn, resume: false })

  return (await sandbox.getInfo()).machine.spec?.vcpus
}

/** instabox resizes only a machine that is shut down; the size applies at its next start. */
export async function resizeMachine(
  conn: ConnectionOptions,
  sandboxId: string,
  size: { vcpus: number; memMiB: number },
): Promise<void> {
  const sandbox = await Sandbox.connect(sandboxId, { ...conn, resume: false })

  const { state } = await sandbox.getInfo()

  if (state !== 'stopped')
    throw new AppError(
      409,
      state === 'running' ? 'box_running' : 'box_state',
      'instabox changes the size only of a Box that is shut down.',
    )
  await send(conn, 'PATCH', machinePath(sandboxId), size)
}
