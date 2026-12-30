/** Whether a document has typed text not saved. Its backup lives in this window's session, which a
 * restart erases, and stays there after the person moves to another page. */
export function hasLeftDrafts(): boolean {
  try {
    const { sessionStorage } = window

    return Array.from({ length: sessionStorage.length }, (_, index) =>
      sessionStorage.key(index),
    ).some((key) => key?.startsWith('["drive",'))
  } catch {
    return false
  }
}
