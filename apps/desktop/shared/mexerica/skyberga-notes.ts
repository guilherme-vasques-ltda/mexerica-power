// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A note is what the person wants done their way in one app. What a window asks about notes and what
// main answers, checked on both sides.
import { oneOf, record } from './json-shape.ts'
import { list, only, words } from './skyberga-saved/types.ts'

export const NOTES_IPC = 'skyberga:v2:notes'
export const NOTE_MAX = 500
export const MAX_NOTES = 100

export type NoteApp = { bundleId: string; name: string }
export type AppNote = { app: NoteApp; text: string }
/** What goes to the AI with the window of the app. A null text takes back the one it had. */
export type PersonNote = { app: string; text: string | null }
export type NotesState = {
  /** `unreadable`: the file is not as this app left it, and nothing in it is used. */
  vault: 'ready' | 'none' | 'unreadable'
  list: AppNote[]
  /** Just erased, for Undo. */
  removed: AppNote | null
}
export type NotesCommand =
  | { type: 'state' | 'pick' | 'restore' | 'startOver' }
  /** `was`: the app the note was for, when one is edited. */
  | { type: 'save'; app: NoteApp; text: string; was?: string }
  | { type: 'remove'; bundleId: string }

/** `protected`: Skyberga never works in that app. */
const NOTE_PROBLEMS = ['secret', 'protected', 'taken', 'full', 'vault', 'nothing'] as const

export type NoteProblem = (typeof NOTE_PROBLEMS)[number]
export type NotesReply =
  /** `picked`: the app chosen in the window of macOS, or null when none was. */
  | { ok: true; state: NotesState; picked?: NoteApp | null }
  | { ok: false; problem: NoteProblem; app?: string }
/** Null when main did not answer, or this computer has no notes. */
export type SkybergaNotesBridge = (command: NotesCommand) => Promise<NotesReply | null>

const isBundle = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/.test(value)

function isNoteApp(value: unknown): value is NoteApp {
  const app = only(value, ['bundleId', 'name'])

  return !!app && isBundle(app.bundleId) && words(app.name, 120)
}

function isAppNote(value: unknown): value is AppNote {
  const note = only(value, ['app', 'text'])

  return !!note && isNoteApp(note.app) && words(note.text, NOTE_MAX, true)
}

export const isNotesList = (value: unknown): value is AppNote[] => list(value, MAX_NOTES, isAppNote)

export function isNotesCommand(value: unknown): value is NotesCommand {
  const type = record(value)?.type

  if (type === 'save') {
    const command = only(value, ['type', 'app', 'text'], ['was'])

    return (
      !!command &&
      isNoteApp(command.app) &&
      words(command.text, NOTE_MAX, true) &&
      (command.was === undefined || isBundle(command.was))
    )
  }
  if (type === 'remove') return isBundle(only(value, ['type', 'bundleId'])?.bundleId)

  return oneOf(only(value, ['type'])?.type, ['state', 'pick', 'restore', 'startOver'])
}

export function isNotesReply(value: unknown): value is NotesReply {
  const done = only(value, ['ok', 'state'], ['picked'])

  if (done) {
    const state = only(done.state, ['vault', 'list', 'removed'])

    return (
      done.ok === true &&
      !!state &&
      oneOf(state.vault, ['ready', 'none', 'unreadable']) &&
      isNotesList(state.list) &&
      (state.removed === null || isAppNote(state.removed)) &&
      (done.picked === undefined || done.picked === null || isNoteApp(done.picked))
    )
  }
  const failed = only(value, ['ok', 'problem'], ['app'])

  return (
    !!failed &&
    failed.ok === false &&
    oneOf(failed.problem, NOTE_PROBLEMS) &&
    (failed.app === undefined || words(failed.app, 120))
  )
}
