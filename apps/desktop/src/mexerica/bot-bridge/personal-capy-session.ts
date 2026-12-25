let current = { version: 0, pending: 0 }
const listeners = new Set<() => void>()
const empty: readonly string[] = []
let selection = { scope: '', ids: empty }
let opened = { scope: '', id: '' }

type Draft = { text: string; clientKey?: string; pending?: boolean }
const blank: Draft = { text: '' }
const drafts = new Map<string, Draft>()

export const readDraft = (id: string) => drafts.get(id) ?? blank

function saveDraft(id: string, draft: Draft) {
  if (draft.text) drafts.set(id, draft)
  else drafts.delete(id)
  listeners.forEach((listener) => listener())
}

export function editDraft(id: string, text: string) {
  const draft = readDraft(id)

  if (!draft.pending) saveDraft(id, { text })
}

export async function sendDraft(
  id: string,
  send: (text: string, clientKey: string) => Promise<{ id: string }>,
) {
  const draft = readDraft(id)

  if (!draft.text.trim() || draft.pending) return
  const clientKey = draft.clientKey ?? crypto.randomUUID()
  const attempt = { text: draft.text, clientKey, pending: true }

  saveDraft(id, attempt)
  try {
    const receipt = await send(draft.text.trim(), clientKey)

    if (readDraft(id) !== attempt) return
    saveDraft(id, blank)

    return receipt.id
  } catch {
    if (readDraft(id) === attempt) saveDraft(id, { text: draft.text, clientKey })
  }
}

export function selectedCaptains(scope: string) {
  return selection.scope === scope ? selection.ids : empty
}

export function selectCaptain(scope: string, id: string, selected: boolean) {
  const ids = selectedCaptains(scope).filter((value) => value !== id)

  if (selected && ids.length < 10) ids.push(id)
  selection = { scope, ids }
  listeners.forEach((listener) => listener())
}

export function openedCaptain(scope: string) {
  return opened.scope === scope ? opened.id : ''
}

export function openCaptain(scope: string, id: string) {
  opened = { scope, id }
  listeners.forEach((listener) => listener())
}

export const capyConnectionState = () => current

export function subscribeCapyConnection(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

function change(pending: number) {
  current = { version: current.version + 1, pending: current.pending + pending }
  listeners.forEach((listener) => listener())
}

export async function duringCapyConnectionChange<T>(call: () => Promise<T>) {
  change(1)
  try {
    const result = await call()

    drafts.clear()
    selection = { scope: '', ids: empty }
    opened = { scope: '', id: '' }

    return result
  } finally {
    change(-1)
  }
}

export function nextCapyPage(pages: (string | undefined)[], cursor: string) {
  return pages.includes(cursor) ? pages : [...pages, cursor]
}

export function previousCapyPage(pages: (string | undefined)[]) {
  return pages.length > 1 ? pages.slice(0, -1) : pages
}
