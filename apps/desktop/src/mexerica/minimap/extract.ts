import { plainInline, pickRailTurns } from '../../components/agent/panel/railTurns.ts'

import type { Message } from '../../components/agent/panel/model.ts'

/** Fewer items than this fit at a glance; the map would only add noise. */
export const MIN_MINIMAP_ITEMS = 3

export type MinimapItem = {
  id: string
  title: string
  level?: 1 | 2 | 3
}

export type ActiveRect = { top: number; bottom: number } | null

/** One item per user request, in the order the person wrote them. */
export function extractConversationItems(messages: readonly Message[]): MinimapItem[] {
  return pickRailTurns([...messages]).map((turn) => ({ id: turn.id, title: turn.title }))
}

type Fence = { char: string; length: number; rest: string }

function leadingSpaces(line: string): number {
  let spaces = 0

  while (spaces < 3 && line.charAt(spaces) === ' ') spaces += 1

  return spaces
}

function fenceMarker(line: string): Fence | null {
  const start = leadingSpaces(line)
  const char = line.charAt(start)

  if (char !== '`' && char !== '~') return null
  let length = 0

  while (line.charAt(start + length) === char) length += 1
  if (length < 3) return null

  return { char, length, rest: line.slice(start + length) }
}

function stripClosingHashes(text: string): string {
  let end = text.length

  while (end > 0 && text.charAt(end - 1) === '#') end -= 1
  if (end === text.length || end === 0) return text
  if (text.charAt(end - 1) !== ' ' && text.charAt(end - 1) !== '\t') return text
  let before = end - 1

  while (before > 0 && [' ', '\t'].includes(text.charAt(before - 1))) before -= 1

  return text.slice(0, before)
}

function parseHeading(line: string): { level: 1 | 2 | 3; title: string } | null {
  const start = leadingSpaces(line)
  let hashes = 0

  while (hashes < 4 && line.charAt(start + hashes) === '#') hashes += 1
  if (hashes < 1 || hashes > 3) return null
  const gap = line.charAt(start + hashes)

  if (gap !== ' ' && gap !== '\t') return null
  const title = plainInline(stripClosingHashes(line.slice(start + hashes + 1).trimEnd())).trim()

  return title ? { level: hashes as 1 | 2 | 3, title } : null
}

/** h1 to h3 headings of a Markdown text, outside code blocks, as plain labels. */
export function extractDocumentHeadings(markdown: string): MinimapItem[] {
  const items: MinimapItem[] = []
  let fence: Fence | null = null

  for (const line of markdown.split(/\r?\n/)) {
    const marker = fenceMarker(line)

    if (fence) {
      if (
        marker &&
        marker.char === fence.char &&
        marker.length >= fence.length &&
        marker.rest.trim() === ''
      )
        fence = null
      continue
    }
    if (marker) {
      fence = marker
      continue
    }
    const heading = parseHeading(line)

    if (!heading) continue
    items.push({
      id: `heading-${String(items.length)}`,
      title: heading.title,
      level: heading.level,
    })
  }

  return items
}

/** Which item sits at the top of what is visible: the first still on screen, or the last passed. */
export function activeIndexAt(
  rects: readonly ActiveRect[],
  viewTop: number,
  viewBottom: number,
): number {
  if (rects.length === 0) return 0
  let lastAbove = -1

  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index]

    if (!rect) continue
    if (rect.bottom <= viewTop) {
      lastAbove = index
      continue
    }
    if (rect.top < viewBottom) return index

    return lastAbove >= 0 ? lastAbove : Math.min(index, rects.length - 1)
  }

  return lastAbove >= 0 ? lastAbove : 0
}
