// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { dropUnsavedText, keepUnsavedText, readUnsavedText } from '../unsaved-text/kept.ts'

import type { DriveDoc, DriveGrant, DriveInput } from './contract'

export type Draft = Pick<DriveDoc, 'title' | 'folder' | 'content' | 'template'>
/** `base` is what the person started from; a backup made before it was kept has none. */
export type Work = { head: DriveDoc; draft: Draft; conflict: boolean; base?: Draft }

export function fields({ title, folder, content, template }: Draft): Draft {
  return { title, folder, content, template }
}

export function sameDraft(a: Draft, b: Draft) {
  return (
    a.title === b.title &&
    a.folder === b.folder &&
    a.content === b.content &&
    a.template === b.template
  )
}

function hasControl(text: string) {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)

    if (code < 0x20 || code === 0x7f) return true
  }

  return false
}

// Match bot-storage/names.ts sharedFolder, plus Drive's 256-character path limit.
export function validFolder(folder: string) {
  if (!folder) return true
  const segments = folder.split('/')

  return (
    folder.length <= 256 &&
    segments.length <= 8 &&
    segments.every(
      (part) =>
        part.length > 0 &&
        part !== '.' &&
        part !== '..' &&
        part.trim() === part &&
        !part.endsWith('.') &&
        !/[\\:*?"<>|]/u.test(part) &&
        !hasControl(part) &&
        new TextEncoder().encode(part).byteLength <= 255,
    )
  )
}

export function validDraft(draft: Draft) {
  return (
    Boolean(draft.title.trim()) &&
    draft.title.length <= 160 &&
    draft.content.length <= 250000 &&
    validFolder(draft.folder.normalize('NFC'))
  )
}

function storedDraft(value: unknown): value is Draft {
  const draft = value as Partial<Draft> | null | undefined

  return (
    typeof draft?.title === 'string' &&
    typeof draft.content === 'string' &&
    typeof draft.folder === 'string' &&
    typeof draft.template === 'boolean'
  )
}

export function openWork(head: DriveDoc, key?: string): Work {
  const clean = { head, draft: fields(head), conflict: false, base: fields(head) }

  if (!key) return clean
  try {
    // This window's own text first, then the one left when the app closed.
    const saved = (JSON.parse(window.sessionStorage.getItem(key) ?? 'null') ??
      readUnsavedText(key)) as {
      draft: Draft
      version: number
      conflict: boolean
      base?: unknown
    } | null

    if (!saved) return clean
    const draft = saved.draft

    if (storedDraft(draft) && !sameDraft(draft, head)) {
      return {
        head,
        draft: fields(draft),
        // Archived or no longer theirs to edit, the text can still be copied or discarded.
        conflict:
          saved.conflict || saved.version !== head.version || !head.canEdit || head.archived,
        base: storedDraft(saved.base) ? fields(saved.base) : undefined,
      }
    }
  } catch {
    // A corrupt or inaccessible backup must never block opening a document.
  }

  return clean
}

export function backUp(key: string, work: Work) {
  const text = { draft: work.draft, version: work.head.version, conflict: work.conflict }
  const whole = { ...text, base: work.base }
  const clean = sameDraft(work.draft, work.head)

  // Too big with the starting text: the draft matters more.
  if (clean) dropUnsavedText(key)
  else if (!keepUnsavedText(key, whole)) keepUnsavedText(key, text)
  try {
    if (clean) window.sessionStorage.removeItem(key)
    else {
      try {
        window.sessionStorage.setItem(key, JSON.stringify(whole))
      } catch {
        window.sessionStorage.setItem(key, JSON.stringify(text))
      }
    }
  } catch {
    // Explicit close and beforeunload still guard unsaved work without storage.
  }
}

export function backedUp(key: string) {
  try {
    return window.sessionStorage.getItem(key) !== null
  } catch {
    return false
  }
}

export const keptOnDisk = (key: string) => readUnsavedText(key) !== undefined

// Only replace the buffer when it still matches what was sent. Typing (even
// reverting to the old head) while a request is running belongs to the next save.
export function receive(work: Work, head: DriveDoc, sent?: Draft): Work {
  if (
    head.id !== work.head.id ||
    head.version < work.head.version ||
    (head.sequence !== undefined &&
      work.head.sequence !== undefined &&
      head.sequence < work.head.sequence)
  )
    return work
  if (sameDraft(work.draft, sent ?? work.head) || sameDraft(work.draft, head)) return openWork(head)

  return {
    head,
    draft: work.draft,
    conflict:
      !sent && (work.conflict || head.version !== work.head.version || !sameDraft(head, work.head)),
    // Typing during our own save starts from what was saved; a change from elsewhere does not.
    base: sent ? fields(head) : work.base,
  }
}

export function personalCopy(draft: Draft, title: string): DriveInput {
  return {
    scope: 'personal',
    folder: '',
    template: false,
    title: title.slice(0, 160),
    content: draft.content,
  }
}

export function exportName(title: string) {
  const name = title
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, '-')
    .replace(/\.md$/i, '')
    .trim()
    .replace(/^[. ]+/u, '')

  return `${name || 'document'}.md`
}

export function changeGrant(
  grants: DriveGrant[],
  target: Pick<DriveGrant, 'kind' | 'id'>,
  role: string,
) {
  const remaining = grants.filter((g) => g.kind !== target.kind || g.id !== target.id)

  if (role === 'reader' || role === 'editor')
    remaining.push({ kind: target.kind, id: target.id, role })

  return remaining
}
