import { isSafeUrl } from '@mexerica/chat-ui'

import type { SourceItem } from '@mexerica/chat-ui'

export const FOCUS_SOURCE_EVENT = 'mexerica:focus-source'

/** Resolves display domain from explicit `domain` or an `https:` URL (never makes network calls). */
export function resolveSourceDomain(item: SourceItem): string | null {
  if (item.domain?.trim()) return item.domain.trim()
  if (item.url && isSafeUrl(item.url)) {
    try {
      const parsed = new URL(item.url)

      if (parsed.protocol === 'https:') return parsed.hostname.replace(/^www\./i, '')
    } catch {
      return null
    }
  }

  return null
}

/** Single uppercase initial for the privacy-preserving domain badge (never fetches third-party favicons). */
export function domainInitial(domain: string | null): string | null {
  if (!domain) return null
  const match = /[a-z0-9]/iu.exec(domain)

  return match ? match[0].toUpperCase() : null
}

/** Safe `https:` URL for a source item, or `null` when absent or disallowed. */
export function safeSourceUrl(item: SourceItem): string | null {
  if (!item.url || !isSafeUrl(item.url)) return null
  try {
    const parsed = new URL(item.url)

    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

/** Dispatches a DOM event asking any rendered `Sources` block with `id` to expand, scroll, and highlight. */
export function focusSourceById(id: number): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<{ id: number }>(FOCUS_SOURCE_EVENT, { detail: { id } }))
}

/** Finds a rendered source element's tooltip snippet from the DOM if present. */
export function readSourceTooltip(id: number): string | undefined {
  if (typeof document === 'undefined') return undefined
  const el = document.querySelector<HTMLElement>(`[data-source-item-id="${String(id)}"]`)

  return el?.dataset.sourceTooltip || undefined
}
