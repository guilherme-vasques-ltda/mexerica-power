// Undoing rounds from the screen (MEP-1305), with no Electron here. A conversation's rounds are
// read from this account's vaults; each round goes back in the worker, the newest first, and a
// file a round created goes to the Trash here once it is checked again. Nothing on the server is
// touched and no message is removed.
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { vaultBytes } from './engine.ts'
import { exportRound } from './export-round.ts'
import { readJson, readTurns } from './read.ts'
import { readCurrent } from './restore-fs.ts'
import { listVaults } from './retention.ts'
import { sameNode } from './same-file.ts'

import type {
  UndoBlock,
  UndoItem,
  UndoOutcome,
  UndoPreview,
  UndoTurn,
} from '../../../shared/mexerica/turn-undo-screen.ts'
import type { CheckpointPool } from './pool.ts'
import type { ToTrash, TurnUndoInput, TurnUndoResult } from './restore.ts'
import type { CheckpointRecord, Folder } from './types.ts'

/** Whether a Bot of this computer works now; `unknown` when one of them does not answer. */
export type BotState = 'idle' | 'active' | 'unknown'

export type UndoDeps = {
  base: string
  owner: () => string | null
  pool: Pick<CheckpointPool, 'run' | 'seal' | 'reopen'>
  bots: () => Promise<BotState>
  trash: (file: string) => Promise<void>
  /** The person put files back: the conversation's next prompt tells the Bot. */
  undone: (sessionId: string, files: number) => void
  now?: () => number
}

type Found = { folder: Folder; record: CheckpointRecord }

const ID = /^[\w.:@-]{1,200}$/u

const summary = ({ record }: Found): UndoTurn => {
  const back = new Set(record.restored.map((item) => item.rel))
  const count = (change: string) => record.files.filter((file) => file.change === change).length

  return {
    checkpointId: record.id,
    turnKey: record.turnKey,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    created: count('created'),
    modified: count('modified'),
    deleted: count('deleted'),
    more: record.more,
    undone: record.files.length > 0 && record.files.every((file) => back.has(file.rel)),
  }
}

export function checkpointUndo(deps: UndoDeps) {
  const undoing = new Set<string>()
  const running = new Set<AbortController>()

  async function vaults() {
    const owner = deps.owner()

    if (!owner) return []

    return (await listVaults(deps.base)).filter((item) => item.owner === owner)
  }

  /** A conversation's rounds on this computer, oldest first. */
  async function rounds(sessionId: string): Promise<Found[]> {
    if (typeof sessionId !== 'string' || !ID.test(sessionId)) return []
    const found: Found[] = []

    for (const { vault } of await vaults()) {
      const root = await readJson<{ root?: unknown; identity?: unknown }>(
        path.join(vault, 'root.json'),
      )

      if (typeof root?.root !== 'string' || typeof root.identity !== 'string') continue
      const folder = { root: root.root, identity: root.identity, vault }

      for (const { record } of await readTurns(vault))
        if (record.sessionId === sessionId) found.push({ folder, record })
    }

    return found.sort((a, b) => a.record.endedAt - b.record.endedAt)
  }

  /** The rounds asked for, newest first; all of the conversation's when none is named. */
  async function picked(sessionId: string, checkpointIds?: string[]) {
    const all = await rounds(sessionId)
    const ids = Array.isArray(checkpointIds) ? new Set(checkpointIds) : undefined

    return all.filter(({ record }) => !ids || ids.has(record.id)).reverse()
  }

  const undoOne = (
    found: Found,
    input: Omit<TurnUndoInput, 'folder' | 'checkpointId'>,
    signal?: AbortSignal,
  ) =>
    deps.pool.run<TurnUndoResult>(
      found.folder.vault,
      'undo',
      [{ folder: found.folder, checkpointId: found.record.id, ...input }],
      signal,
    )

  async function preview(sessionId: string, checkpointIds?: string[]): Promise<UndoPreview> {
    const chosen = await picked(sessionId, checkpointIds)
    const restorable: UndoItem[] = []
    const skipped: UndoItem[] = []
    const shown = new Set<string>()
    const ids = new Set(chosen.map(({ record }) => record.id))
    const endedAt = new Map(chosen.map(({ record }) => [record.endedAt, record.id]))

    for (const found of chosen) {
      const result = await undoOne(found, { dryRun: true }).catch(() => null)

      if (!result) continue
      for (const item of result.restored) {
        if (shown.has(item.rel)) continue
        shown.add(item.rel)
        restorable.push(item)
      }
      for (const item of result.skipped) {
        const coming =
          item.reason === 'changed_later_turn' &&
          item.laterAt !== undefined &&
          ids.has(endedAt.get(item.laterAt) ?? '')

        if (coming && shown.has(item.rel)) continue
        skipped.push(item)
      }
    }

    return { turns: chosen.map(summary).reverse(), restorable, skipped }
  }

  async function sendToTrash(folder: Folder, item: ToTrash) {
    const file = path.join(folder.root, ...item.rel.split('/'))
    const parent = path.dirname(file)
    const now = await readCurrent(file)

    if (
      !('hash' in now) ||
      now.hash !== item.current ||
      !sameNode(now, item) ||
      (await realpath(parent).catch(() => '')) !== parent
    )
      return 'changed_outside' as const
    try {
      await deps.trash(file)

      return null
    } catch {
      return 'no_trash' as const
    }
  }

  async function blocked(roots: string[]): Promise<UndoBlock | null> {
    if (!deps.owner()) return 'off'
    if (roots.some((root) => undoing.has(root))) return 'undoing'
    const bots = await deps.bots().catch((): BotState => 'unknown')

    return bots === 'idle' ? null : bots
  }

  async function restore(
    sessionId: string,
    checkpointIds: string[],
    rels?: string[],
  ): Promise<UndoOutcome> {
    const chosen = await picked(sessionId, checkpointIds)
    const roots = [...new Set(chosen.map(({ folder }) => folder.root))]
    const block = await blocked(roots)

    if (block) return { ok: false, block }
    if (roots.some((root) => undoing.has(root))) return { ok: false, block: 'undoing' }
    for (const root of roots) undoing.add(root)
    const abort = new AbortController()
    const restored: UndoItem[] = []
    const skipped: UndoItem[] = []
    let stopped = false

    running.add(abort)
    try {
      for (const found of chosen) {
        if (stopped) break
        const result = await undoOne(
          found,
          Array.isArray(rels) ? { rels } : {},
          abort.signal,
        ).catch(() => null)

        if (!result) continue
        const done: CheckpointRecord['restored'] = []

        for (const item of result.trash) {
          const reason = await sendToTrash(found.folder, item)
          const shown = result.restored.find((entry) => entry.rel === item.rel)

          if (!shown) continue
          if (reason) {
            result.restored.splice(result.restored.indexOf(shown), 1)
            result.skipped.push({ ...shown, reason })
          } else done.push({ rel: item.rel, at: (deps.now ?? Date.now)(), current: item.current })
        }
        await deps.pool
          .run(found.folder.vault, 'markRestored', [found.folder.vault, found.record.id, done])
          .catch(() => {})
        restored.push(...result.restored)
        skipped.push(...result.skipped)
        stopped = result.stopped
      }
    } finally {
      running.delete(abort)
      for (const root of roots) undoing.delete(root)
    }
    if (restored.length > 0) deps.undone(sessionId, restored.length)

    return { ok: true, restored, skipped, stopped }
  }

  return {
    async copyRound(
      sessionId: string,
      teamId: string,
      id: string,
      rels: string[],
      downloads: string,
      valid: () => boolean,
    ) {
      const found = (await rounds(sessionId)).at(-1)

      if (!found || found.record.teamId !== teamId || found.record.id !== id) return null

      return exportRound(found.folder, found.record, rels, downloads, valid)
    },
    latestForTeam: async (sessionId: string, teamId: string) => {
      const latest = (await rounds(sessionId)).at(-1)?.record

      return latest?.teamId === teamId ? latest.id : undefined
    },
    list: async (sessionId: string) => (await rounds(sessionId)).map(summary),
    preview,
    restore,
    /** A prompt came: every undo stops after the file it is on. */
    abortAll() {
      for (const abort of running) abort.abort()
    },
    async usedBytes() {
      let total = 0

      for (const { vault } of await vaults()) total += await vaultBytes(vault)

      return total
    },
    /** Erases this account's copies, once whatever its folders wait on is done. */
    async erase() {
      const owner = deps.owner()

      if (!owner || undoing.size > 0) return false
      const dir = path.join(deps.base, owner)

      try {
        await deps.pool.seal(dir, 'erase', [deps.base, dir])
      } finally {
        deps.pool.reopen(dir)
      }

      return true
    },
  }
}
