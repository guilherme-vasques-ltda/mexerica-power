import { activeIndexAt } from './extract.ts'

import type { ActiveRect, MinimapItem } from './extract.ts'

export const VIEW_INSET = 16
export const JUMP_OFFSET = 16

const SCROLLS = /(auto|scroll|overlay)/

export function findScrollContainer(node: HTMLElement | null): HTMLElement | null {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null
  let current = node?.parentElement ?? null

  while (current) {
    const style = window.getComputedStyle(current)

    if (SCROLLS.test(`${style.overflowY} ${style.overflow}`)) return current
    current = current.parentElement
  }

  return null
}

export function conversationTargets(
  root: HTMLElement | null,
  items: readonly MinimapItem[],
): (HTMLElement | null)[] {
  if (!root) return items.map(() => null)
  const byId = new Map<string, HTMLElement>()

  for (const node of root.querySelectorAll<HTMLElement>('[data-message-id]')) {
    const id = node.dataset.messageId

    if (id && !byId.has(id)) byId.set(id, node)
  }

  return items.map((item) => byId.get(item.id) ?? null)
}

const headingText = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase()

export function documentTargets(
  root: HTMLElement | null,
  items: readonly MinimapItem[],
): (HTMLElement | null)[] {
  if (!root) return items.map(() => null)
  const scoped = [...root.querySelectorAll<HTMLElement>('article h1, article h2, article h3')]
  const headings =
    scoped.length > 0 ? scoped : [...root.querySelectorAll<HTMLElement>('h1, h2, h3')]
  let cursor = 0

  return items.map((item, index) => {
    const wanted = headingText(item.title)

    for (let at = cursor; at < headings.length; at += 1) {
      const heading = headings.at(at)

      if (heading && headingText(heading.textContent ?? '') === wanted) {
        cursor = at + 1

        return heading
      }
    }
    const fallback = headings.at(index) ?? null

    if (fallback) cursor = Math.max(cursor, index + 1)

    return fallback
  })
}

/** Index highlighted as current, or null when the pane has no layout yet. */
export function activeIndexFor(
  root: HTMLElement | null,
  targets: readonly (HTMLElement | null)[],
): number | null {
  if (!root) return null
  const rootRect = root.getBoundingClientRect()

  if (rootRect.height <= 0) return null
  const rects: ActiveRect[] = targets.map((target) => {
    if (!target) return null
    const rect = target.getBoundingClientRect()

    return { top: rect.top - rootRect.top, bottom: rect.bottom - rootRect.top }
  })

  return activeIndexAt(rects, VIEW_INSET, rootRect.height)
}
