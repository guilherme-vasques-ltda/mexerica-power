// What was being written and not yet sent. It outlives moving to another issue and back, and
// lives only in this window.
export type Draft = { text: string; id: string }

const drafts = new Map<string, Draft>()

export const draftOf = (key: string): Draft => {
  const found = drafts.get(key) ?? { text: '', id: crypto.randomUUID() }

  drafts.set(key, found)

  return found
}

export const keepDraft = (key: string, draft: Draft) => {
  drafts.set(key, draft)
}

export const dropDraft = (key: string) => {
  drafts.delete(key)
}
