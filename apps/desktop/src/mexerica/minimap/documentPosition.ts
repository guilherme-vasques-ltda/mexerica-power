import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

export type DocumentPosition = { index: number; offset: number }
const MAX_POSITIONS = 64
const positions = new Map<string, DocumentPosition>()

export function documentPositionKey(
  userId: string,
  teamId: string,
  conversationId: string | null | undefined,
  artifactId: string,
  version: number,
  attachmentText?: string,
): string | undefined {
  if (!userId || !teamId || !conversationId) return undefined
  const content =
    attachmentText === undefined ? null : bytesToHex(sha256(utf8ToBytes(attachmentText)))

  return JSON.stringify([userId, teamId, conversationId, artifactId, version, content])
}

export function getDocumentPosition(key: string): DocumentPosition | undefined {
  const position = positions.get(key)

  if (position) rememberDocumentPosition(key, position)

  return position
}

export function rememberDocumentPosition(key: string, position: DocumentPosition) {
  positions.delete(key)
  positions.set(key, position)
  if (positions.size > MAX_POSITIONS) positions.delete(positions.keys().next().value!)
}

/** The first rendered Markdown block at the viewport's top and its signed offset. */
export function captureDocumentPosition(
  root: HTMLElement,
  blocks: HTMLCollection,
): DocumentPosition | undefined {
  const viewport = root.getBoundingClientRect()

  if (!blocks.length || viewport.height <= 0) return undefined
  const top = viewport.top + root.clientTop
  let low = 0
  let high = blocks.length - 1

  // Paragraphs are in document order. Search by bottom so a wrapped paragraph
  // crossing the viewport edge keeps its place ahead of the next heading.
  while (low < high) {
    const middle = Math.floor((low + high) / 2)

    if (blocks[middle].getBoundingClientRect().bottom <= top) low = middle + 1
    else high = middle
  }

  return { index: low, offset: top - blocks[low].getBoundingClientRect().top }
}

export function restoreDocumentPosition(
  root: HTMLElement,
  blocks: HTMLCollection,
  position: DocumentPosition,
) {
  const block = blocks[position.index]

  if (!block) return
  const { top, height } = block.getBoundingClientRect()
  // A wider pane may wrap the anchor block into fewer lines.
  const offset = Math.min(position.offset, Math.max(0, height - 1))

  root.scrollTop += top - root.getBoundingClientRect().top - root.clientTop + offset
}
