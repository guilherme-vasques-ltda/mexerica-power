// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type DraftChoice = 'new' | 'replace' | 'cancel'

type Pending = { resolve: (choice: DraftChoice) => void }

let pending: Pending | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

/** Asks what to do when the destination composer already has a draft. */
export function askDraftChoice(): Promise<DraftChoice> {
  pending?.resolve('cancel')
  const promise = new Promise<DraftChoice>((resolve) => {
    pending = { resolve }
  })

  emit()

  return promise
}

export function answerDraftChoice(choice: DraftChoice) {
  const current = pending

  if (!current) return
  pending = null
  emit()
  current.resolve(choice)
}

export function subscribeDraftPrompt(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function hasDraftPrompt(): boolean {
  return pending !== null
}
