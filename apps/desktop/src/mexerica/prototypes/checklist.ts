import { accountScoped } from '../../app/accountStorage.ts'

import { sha256 } from './reference.ts'

import type { PageOrigin } from '../../../shared/mexerica/pages'

const ITEM = 'mexerica-checklist-item'
const TOKEN = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const KEY = 'mexerica.page-checklist.v1:'
const CHANGED = 'mexerica-page-checklist-changed'

export type ChecklistItem = { label: string; identity: string }

export async function checklistItems(bytes: Uint8Array): Promise<ChecklistItem[]> {
  // Template contents are inert and stay detached, even if the page includes scripts or media.
  const template = document.createElement('template')

  template.innerHTML = new TextDecoder().decode(bytes)
  const tags = template.content.querySelectorAll(`meta[name="${ITEM}"]`)

  if (tags.length > 50) return []
  const ids = new Set<string>()
  const items: { id: string; revision: string; label: string }[] = []

  for (const tag of tags) {
    const id = tag.getAttribute('data-id') ?? ''
    const revision = tag.getAttribute('data-revision') ?? ''
    const label = (tag.getAttribute('content') ?? '').normalize().trim().replace(/\s+/gu, ' ')

    if (
      !TOKEN.test(id) ||
      !TOKEN.test(revision) ||
      ids.has(id) ||
      !label ||
      label.length > 160 ||
      /[\p{Cc}\p{Bidi_Control}]/u.test(label)
    )
      return []

    ids.add(id)
    items.push({ id, revision, label })
  }

  return Promise.all(
    items.map(async ({ id, revision, label }) => ({
      label,
      identity: await sha256(
        new TextEncoder().encode(JSON.stringify([id, revision, label])).buffer,
      ),
    })),
  )
}

function checklistPrefix(userId: string, { teamId, botId, artifactId }: PageOrigin) {
  return accountScoped(KEY + JSON.stringify([userId, teamId, botId, artifactId])) + ':'
}

export function checklistKeys(userId: string, origin: PageOrigin, items: ChecklistItem[]) {
  const prefix = checklistPrefix(userId, origin)

  return items.map(({ identity }) => prefix + identity)
}

export function clearPageChecklist(userId: string, origin: PageOrigin) {
  const prefix = checklistPrefix(userId, origin)

  try {
    const storage = window.localStorage
    const keys = Object.keys(storage).filter((key) => key.startsWith(prefix))

    for (const key of keys) storage.removeItem(key)
  } catch {
    // Local storage may be unavailable after a successful Drive deletion.
  }
  refreshChecklist()
}

export function readChecklist(keys: string[]) {
  try {
    return keys.map((key) => (window.localStorage.getItem(key) === '1' ? '1' : '0')).join('')
  } catch {
    return null
  }
}

export function saveChecklistItem(key: string, checked: boolean) {
  if (checked) window.localStorage.setItem(key, '1')
  else window.localStorage.removeItem(key)

  refreshChecklist()
}

export function refreshChecklist() {
  window.dispatchEvent(new window.Event(CHANGED))
}

export function subscribeToChecklist(update: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(KEY)) update()
  }

  window.addEventListener('storage', storage)
  window.addEventListener(CHANGED, update)

  return () => {
    window.removeEventListener('storage', storage)
    window.removeEventListener(CHANGED, update)
  }
}
