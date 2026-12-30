type Left = { entry: string; userId: string; title: string }

/** Documents with typed text not saved. The backup lives in this window's session, so closing the
 * window or restarting the app erases it, also when the document itself is no longer open. */
export function leftDrafts(): Left[] {
  try {
    const { sessionStorage } = window
    const keys = Array.from({ length: sessionStorage.length }, (_, index) =>
      sessionStorage.key(index),
    )

    return keys.flatMap((key) => {
      if (!key?.startsWith('["drive",')) return []
      const value = sessionStorage.getItem(key) ?? ''
      const [, userId] = JSON.parse(key) as [string, string]
      const { draft } = JSON.parse(value) as { draft: { title: string } }

      return [{ entry: key + value, userId, title: draft.title }]
    })
  } catch {
    return []
  }
}
