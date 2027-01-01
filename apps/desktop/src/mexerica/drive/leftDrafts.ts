import { readUnsavedText } from '../unsaved-text/kept.ts'

/** Whether a document has typed text a restart would erase: in this window's session, where it stays
 * after the person moves to another page, and not on disk too. */
export function hasLeftDrafts(): boolean {
  try {
    const { sessionStorage } = window

    return Array.from({ length: sessionStorage.length }, (_, index) =>
      sessionStorage.key(index),
    ).some((key) => key?.startsWith('["drive",') && readUnsavedText(key) === undefined)
  } catch {
    return false
  }
}
