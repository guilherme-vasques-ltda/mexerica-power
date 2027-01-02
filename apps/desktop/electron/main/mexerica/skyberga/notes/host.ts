// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The notes a person writes for apps, as Settings changes them and as Skyberga reads them. Only the
// windows of this app reach them: no tool, page, e-mail or file writes one.
import {
  NOTES_IPC,
  isNotesCommand,
  MAX_NOTES,
} from '../../../../../shared/mexerica/skyberga-notes.ts'
import { frameOf } from '../ipc.ts'
import { holdsSecret } from '../saved/secrets.ts'

import type {
  AppNote,
  NoteApp,
  NoteProblem,
  NotesCommand,
  NotesReply,
  NotesState,
} from '../../../../../shared/mexerica/skyberga-notes.ts'
import type { TrustedFrame } from '../ipc.ts'
import type { LockedStore } from '../saved/store.ts'
import type { IpcMain, WebContents } from 'electron'

export type NotesHostDeps = {
  ipc: Pick<IpcMain, 'handle' | 'removeHandler'>
  trusted: (sender: WebContents) => TrustedFrame | undefined
  store: LockedStore<AppNote>
  account: () => string | null
  /** The window of macOS that chooses an app. */
  pick: () => Promise<NoteApp | null>
  /** The app under the name this computer shows, or null when Skyberga never works in it. */
  known: (app: NoteApp) => Promise<NoteApp | null>
}

type Done = { picked?: NoteApp | null }
type Failure = { problem: NoteProblem; app?: string }

/** Undo waits this long. */
const UNDO_MS = 10 * 60_000
const sameApp = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function createNotesHost({ ipc, trusted, store, account, pick, known }: NotesHostDeps) {
  /** In memory alone: nothing erased stays on the disk. */
  let removed: { account: string; note: AppNote; on: number } | null = null
  let held: { account: string; list: AppNote[] } | null = null

  async function read(owner: string) {
    const kept = await store.read(owner)

    held = { account: owner, list: kept.list }

    return kept
  }

  async function stateOf(owner: string): Promise<NotesState> {
    const waits = removed?.account === owner && performance.now() - removed.on < UNDO_MS

    return { ...(await read(owner)), removed: waits ? removed!.note : null }
  }

  async function put(owner: string, note: AppNote, was?: string): Promise<Failure | Done> {
    if (holdsSecret(note.text)) return { problem: 'secret' }
    const app = await known(note.app)

    if (!app) return { problem: 'protected', app: note.app.name }
    let problem: NoteProblem | null = null
    const written = await store.change(owner, (list) => {
      const others = list.filter((one) => !was || !sameApp(one.app.bundleId, was))

      if (others.some((one) => sameApp(one.app.bundleId, app.bundleId))) problem = 'taken'
      else if (others.length >= MAX_NOTES) problem = 'full'

      return problem
        ? list
        : [...others, { app, text: note.text }].sort((a, b) => a.app.name.localeCompare(b.app.name))
    })

    if (!written) return { problem: 'vault' }
    if (problem) return { problem, app: app.name }
    removed = null

    return {}
  }

  async function obey(owner: string, command: NotesCommand): Promise<Failure | Done> {
    switch (command.type) {
      case 'state':
        return {}
      case 'pick': {
        const chosen = await pick()
        const app = chosen && (await known(chosen))

        return chosen && !app ? { problem: 'protected', app: chosen.name } : { picked: app }
      }
      case 'save':
        return put(owner, { app: command.app, text: command.text.trim() }, command.was)
      case 'remove': {
        const { list } = await read(owner)
        const note = list.find(({ app }) => sameApp(app.bundleId, command.bundleId))

        if (!note) return { problem: 'nothing' }
        if (
          !(await store.change(owner, (all) =>
            all.filter(({ app }) => !sameApp(app.bundleId, command.bundleId)),
          ))
        )
          return { problem: 'vault' }
        removed = { account: owner, note, on: performance.now() }

        return {}
      }
      case 'restore':
        return removed?.account === owner ? put(owner, removed.note) : { problem: 'nothing' }
      case 'startOver':
        await store.erase(owner)
        removed = null

        return {}
    }
  }

  ipc.handle(NOTES_IPC, async (event, command: unknown): Promise<NotesReply | null> => {
    const { sender, senderFrame } = event
    const trusts = () => frameOf(sender, senderFrame, trusted(sender))
    const owner = account()

    if (!owner || !trusts() || !isNotesCommand(command)) return null
    const done = await obey(owner, command)
    const state = await stateOf(owner)

    if (account() !== owner || !trusts()) return null

    return 'problem' in done ? { ok: false, ...done } : { ok: true, state, ...done }
  })

  return {
    /** Reads the notes of whoever is signed in now, so that `noteFor` answers at once. */
    async refresh() {
      const owner = account()

      if (owner && held?.account !== owner) await read(owner)
    },
    noteFor: (bundleId: string) =>
      (held && held.account === account()
        ? held.list.find(({ app }) => sameApp(app.bundleId, bundleId))
        : null) ?? null,
    dispose: () => ipc.removeHandler(NOTES_IPC),
  }
}
