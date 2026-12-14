import { createHash } from 'node:crypto'

import { workspaceUndoStore } from './workspace-undo.ts'

import type { CommandReport } from './workspace-command-host.ts'
import type { CommandRecord } from '../../../../src/mexerica/engine/contract.ts'

type Scope = { owner: string; team: string; chat: string; device: string }
const running = new Map<string, () => void>()
const digest = (fields: string[]) =>
  createHash('sha256').update(JSON.stringify(fields)).digest('hex')

export function commandHistory(appRoot: string, scope: Scope) {
  const { owner, team, chat, device } = scope
  const source = digest([owner, team, chat, device])
  const store = workspaceUndoStore(appRoot, owner, team, chat)
  const key = (id: string) => `${source}:${id}`

  async function record(event: CommandReport) {
    if (owner !== event.owner || device !== event.device || !/^[a-f0-9]{64}$/u.test(event.hash))
      throw new Error('Command history unavailable.')
    const id = digest([source, event.hash])
    const row: CommandRecord = {
      id,
      command: event.command,
      root: event.root,
      state: event.state,
      time: Date.now(),
      ...(event.state === 'completed' && { exitCode: event.exitCode }),
    }

    if (event.state !== 'running') running.delete(key(id))
    await store.set(`history:${id}`, JSON.stringify({ source, row }))
    if (event.state === 'running') running.set(key(id), event.cancel)
  }

  async function list() {
    const records: CommandRecord[] = []

    for (const text of await store.history()) {
      const entry = JSON.parse(text) as { source: string; row: CommandRecord }

      if (entry.source !== source) continue
      const { id, command, root, time, state, exitCode } = entry.row

      if (
        !/^[a-f0-9]{64}$/u.test(id) ||
        typeof command !== 'string' ||
        command.length > 1000 ||
        typeof root !== 'string' ||
        !Number.isSafeInteger(time) ||
        !['running', 'completed', 'stopped'].includes(state) ||
        (state === 'completed' && !Number.isInteger(exitCode))
      )
        continue
      const interrupted = state === 'running' && !running.has(key(id))

      records.push({
        id,
        command,
        root,
        time,
        state: interrupted ? 'stopped' : state,
        ...(state === 'completed' && { exitCode }),
      })
    }

    return records.sort((a, b) => a.time - b.time)
  }

  return {
    record,
    list,
    cancel(id: string) {
      const stop = running.get(key(id))

      if (!stop) return false
      stop()

      return true
    },
  }
}
