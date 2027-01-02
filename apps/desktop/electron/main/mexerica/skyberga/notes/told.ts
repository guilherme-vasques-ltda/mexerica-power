// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AppNote, PersonNote } from '../../../../../shared/mexerica/skyberga-notes.ts'

/** The note of an app the AI has not been told in this request or call yet, once. */
export type UntoldNote = (scope: unknown, bundleId: string | null | undefined) => PersonNote | null

/**
 * What the AI was told of the notes. It is asked before anything is done in an app, so that the note
 * gets there before the first step and never after it. A note is a preference: nothing that asks,
 * refuses or stops reads it.
 */
export function createUntoldNote(noteFor: (bundleId: string) => AppNote | null): UntoldNote {
  let scope: unknown
  const told = new Map<string, AppNote>()

  return (now, bundleId) => {
    if (now !== scope) {
      scope = now
      told.clear()
    }
    if (!bundleId) return null
    const before = told.get(bundleId)
    const note = noteFor(bundleId)

    if (note?.text === before?.text) return null
    if (note) told.set(bundleId, note)
    else told.delete(bundleId)

    return { app: (note ?? before)!.app.name, text: note?.text ?? null }
  }
}
