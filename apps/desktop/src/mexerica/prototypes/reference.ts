import type { PageVersion } from './contract'
import type { PageOrigin } from '../../../shared/mexerica/pages'
import type { PickedElement } from '../../lib/browserAnnotate'

export type Reference = PageOrigin & PageVersion & { title: string; fileId: string }

/** Older cards have no receipt. Identical HTML can belong to different files. */
export function savedRevision(
  versions: PageVersion[],
  hash: string,
  receipt?: { version?: unknown; fileId?: unknown },
) {
  const matches = versions.filter((v) => v.sha256 === hash)

  if (receipt?.version !== undefined || receipt?.fileId !== undefined)
    return matches.find((v) => v.version === receipt.version && v.fileId === receipt.fileId) ?? null

  return matches.length === 1 ? matches[0] : null
}

export async function sha256(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function readPreviewFile(ref: Reference) {
  const bytes = await window.api.mexericaBotStorageBytes(ref.teamId, ref.botId, ref.fileId)

  if (!bytes || (await sha256(new Uint8Array(bytes).buffer)) !== ref.sha256)
    throw new Error('Missing page')

  return bytes
}

// Only the handoff from the card to the browser uses the navigation address.
// The reference stays in the tab after the ticket expires. Never serialize a ticket into a draft.
const opening = new Map<string, Reference>()

export async function previewLink(
  origin: PageOrigin & { title: string },
  revision: PageVersion,
  expectedFileId?: string,
) {
  const { teamId, botId, artifactId, title } = origin
  const args = [teamId, botId, artifactId, revision.version] as const
  const url = expectedFileId
    ? await window.api.mexericaBotPageLink(...args, expectedFileId)
    : await window.api.mexericaBotPageLink(...args)

  if (revision.fileId && revision.canComment) {
    opening.set(url, { teamId, botId, artifactId, title, ...revision, fileId: revision.fileId })
    setTimeout(() => opening.delete(url), 60_000)
  }

  return url
}

export function previewFor(teamId: string, url: string) {
  const ref = opening.get(url)

  return ref?.teamId === teamId ? ref : null
}

export function choices(ref: Reference, versions: PageVersion[], published: number | null) {
  if (
    !versions.some(
      (v) =>
        v.canComment &&
        v.version === ref.version &&
        v.fileId === ref.fileId &&
        v.sha256 === ref.sha256,
    )
  )
    return null

  return {
    latest: versions.at(-1)!,
    online: versions.find((v) => v.version === published),
    published,
  }
}

export function mark(ref: Reference, picked: PickedElement, note: string) {
  const { x, y, width, height } = picked.rect

  return `Drive v${String(ref.version)} · ${ref.fileId}\n\`${picked.selector}\` (${[x, y, width, height].map(Math.round).join(', ')})\n${note.trim()}\n\n`
}
