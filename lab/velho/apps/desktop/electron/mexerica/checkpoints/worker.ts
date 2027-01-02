// The copies are made off the main process (MEP-1305): scanning, hashing and copying a folder
// there would hold up the windows and the tunnel's answers to the server's pings.
import { rm } from 'node:fs/promises'
import { parentPort } from 'node:worker_threads'

import { begin, end, erase } from './engine.ts'
import { markRestored, undoTurn } from './restore.ts'
import { eraseOtherOwners, sweepVault } from './retention.ts'

import type { Budget } from './engine.ts'

export type WorkerRequest = { id: number; op: string; args: unknown[] } | { abort: number }
export type WorkerReply = { id: number; ok: true; value: unknown } | { id: number; ok: false }

const folders = new Map<string, number>()
const budget: Budget = { totalUsed: 0, folders }
const aborts = new Map<number, AbortController>()

type Op = (id: number, ...args: never[]) => Promise<unknown>

const ops: Record<string, Op> = {
  begin: (id, folder: Parameters<typeof begin>[0], avoid: string[]) => {
    const abort = new AbortController()

    aborts.set(id, abort)

    return begin(folder, avoid, budget, abort.signal)
  },
  end: (
    _id,
    folder: Parameters<typeof end>[0],
    avoid: string[],
    input: Parameters<typeof end>[3],
  ) => end(folder, avoid, budget, input),
  sweep: async (_id, base: string, vault: string, now: number) => {
    folders.delete(vault)
    const used = await sweepVault({ base, vault, now })

    if (used > 0) folders.set(vault, used)

    return used
  },
  undo: (id, input: Parameters<typeof undoTurn>[0]) => {
    const abort = new AbortController()

    aborts.set(id, abort)
    folders.delete(input.folder.vault)

    return undoTurn(input, abort.signal)
  },
  markRestored: (_id, ...args: Parameters<typeof markRestored>) => markRestored(...args),
  dropTurn: (_id, file: string) => rm(file, { force: true }),
  used: (_id, total: number) => {
    budget.totalUsed = total

    return Promise.resolve()
  },
  erase: (_id, base: string, target: string) => {
    folders.clear()

    return erase(base, target)
  },
  eraseOthers: (_id, base: string, keep: string | null) => {
    folders.clear()

    return eraseOtherOwners(base, keep)
  },
}

parentPort?.on('message', (message: WorkerRequest) => {
  if ('abort' in message) return aborts.get(message.abort)?.abort()
  const op = ops[message.op]
  const reply = (value: WorkerReply) => parentPort?.postMessage(value)

  if (!op) return reply({ id: message.id, ok: false })
  op(message.id, ...(message.args as never[]))
    .then((value) => reply({ id: message.id, ok: true, value }))
    .catch(() => reply({ id: message.id, ok: false }))
    .finally(() => aborts.delete(message.id))
})
