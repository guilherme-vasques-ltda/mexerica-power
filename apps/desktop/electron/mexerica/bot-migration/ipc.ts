import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

import { stillCurrent } from '../../account-request.ts'
import { chosenBytes, previewBotImport } from '../../agent/bot-import.ts'
import { agentAccount, callJson } from '../../agent/http.ts'

import type {
  MigrationFailure,
  MigrationPick,
  MigrationPreview,
} from '../../../shared/mexerica/bot-migration.ts'
import type { SignedIn } from '../../account-request.ts'
import type { WorkerAnswer } from './worker.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const workerFile = path
  .join(here, 'bot-migration-worker.cjs')
  .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)

type Target = Parameters<typeof previewBotImport>[0]
type Preview = {
  worker: Worker
  id: string
  teamId: string
  account: SignedIn
  dispose: () => void
  busy: boolean
}

// Bound memory and lifetime even on window close, sign-out or a renderer crash.
let active: Preview | undefined
let choosing = false

function openPreview(bytes: Uint8Array, teamId: string, account: SignedIn): Preview {
  active?.dispose()
  // Small reads can share a non-transferable Node buffer pool.
  const data = bytes.byteLength === bytes.buffer.byteLength ? bytes : Uint8Array.from(bytes)
  const worker = new Worker(workerFile, {
    workerData: data,
    transferList: [data.buffer as ArrayBuffer],
    env: {},
  })
  const id = randomUUID()
  const dispose = () => {
    if (active?.id !== id) return
    active = undefined
    clearTimeout(timer)
    account.signal.removeEventListener('abort', dispose)
    void worker.terminate()
  }
  const timer = setTimeout(dispose, 30 * 60_000)

  timer.unref()
  account.signal.addEventListener('abort', dispose, { once: true })
  worker.on('error', dispose)
  worker.once('exit', dispose)
  active = { worker, id, teamId, account, dispose, busy: false }

  return active
}

function answer({ worker, dispose }: Preview, pick?: MigrationPick) {
  return new Promise<WorkerAnswer>((resolve) => {
    const finish = (reply: WorkerAnswer) => {
      clearTimeout(timeout)
      worker.off('message', finish)
      worker.off('exit', fail)
      resolve(reply)
    }
    const fail = () => {
      finish({ error: 'invalid' })
      dispose()
    }
    const timeout = setTimeout(fail, 60_000)

    worker.once('message', finish)
    worker.once('exit', fail)
    if (pick) worker.postMessage(pick)
  })
}

export async function inspectBotMigration(
  teamId: string,
): Promise<MigrationPreview | MigrationFailure | null> {
  if (choosing || active?.busy) throw new Error('Another import is running')
  choosing = true
  try {
    const account = await agentAccount()
    let capability: { migration?: number }

    try {
      capability = await callJson(
        'GET',
        '/agent/bot-imports/capabilities',
        undefined,
        15_000,
        account,
      )
    } catch (error) {
      // A previous server matches the batch-id route instead.
      if ([400, 404].includes((error as { status?: number })?.status ?? 0))
        return { error: 'disabled' }
      throw error
    }
    if (capability.migration !== 1) return { error: 'disabled' }
    const bytes = await chosenBytes(true).catch((error: unknown) => {
      if (error instanceof RangeError) return 'limit' as const
      throw error
    })

    stillCurrent(account)
    if (bytes === 'limit') return { error: 'limit' }
    if (!bytes) return null
    const preview = openPreview(bytes, teamId, account)
    const reply = await answer(preview)

    stillCurrent(account)
    if ('manifest' in reply) return { id: preview.id, ...reply }
    preview.dispose()

    return 'error' in reply ? reply : { error: 'invalid' }
  } finally {
    choosing = false
  }
}

export async function stageBotMigration(
  target: Target,
  id: string,
  pick: MigrationPick,
  newCopy = false,
) {
  const preview = active

  if (!preview || preview.id !== id || preview.teamId !== target.teamId || preview.busy)
    throw new Error('Choose the export again')
  preview.busy = true
  try {
    const bytes = await answer(preview, pick)

    stillCurrent(preview.account)
    if (active !== preview || !(bytes instanceof Uint8Array)) throw new Error('Invalid selection')

    const destination =
      'runtimeId' in target
        ? { teamId: preview.teamId, runtimeId: target.runtimeId, agentRuntime: target.agentRuntime }
        : { teamId: preview.teamId }

    return await previewBotImport(destination, bytes, newCopy, preview.account)
  } finally {
    preview.busy = false
  }
}

export function discardBotMigration(id: string) {
  if (active?.id === id) active.dispose()
}
