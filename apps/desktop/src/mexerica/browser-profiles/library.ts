import { browserAddressUrl, normalizeBrowserUrl } from '../../lib/browserUrl.ts'
import { accountScoped } from '../../app/accountStorage.ts'

export type Link = { url: string; label: string; muted?: boolean; zoom?: number; active?: boolean }
export type Collection = { name: string; pages: Link[] }
export type Library = {
  favorites: Link[]
  history: Link[]
  groups: Collection[]
  home?: string
  engine?: string
}

export function cleanUrl(input?: string) {
  if (!input || input.length > 4096) return
  const url = URL.parse(input)

  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) return
  if (url.pathname.includes('/mexerica-storage/objects/')) return
  if (
    /\/(?:oauth2?|sign-?in|login|auth|callback|reset[-_]?password|magic[-_]?link|verify)(?:\/|$)/iu.test(
      url.pathname,
    )
  )
    return
  if (/(?:^|\/)[\w-]{40,}(?:\/|$)/u.test(url.pathname)) return
  for (const key of [...url.searchParams.keys()]) {
    if (
      !['page', 'lang', 'sort', 'order'].includes(key) ||
      !/^[a-zA-Z0-9_-]{1,24}$/u.test(url.searchParams.get(key) ?? '')
    )
      url.searchParams.delete(key)
  }
  url.hash = ''

  return url.href
}

const key = (id: string) => accountScoped('mexerica.browser.library.' + id)

export function library(id: string): Library {
  const empty = { history: [], favorites: [], groups: [] }

  try {
    const raw = localStorage.getItem(key(id))

    if (!raw) return empty
    const data = JSON.parse(raw) as Library

    if (Array.isArray(data.history) && Array.isArray(data.favorites) && Array.isArray(data.groups))
      return data
  } catch {
    return empty
  }

  return empty
}
export function saveLibrary(id: string, data: Library) {
  localStorage.setItem(key(id), JSON.stringify(data))
}
export function eraseLibrary(id: string) {
  localStorage.removeItem(key(id))
}
export function addressFor(id: string | undefined, address: string) {
  const direct = browserAddressUrl(address)

  if (direct) return direct
  const engine = id && library(id).engine

  if (engine === 'DuckDuckGo')
    return 'https://duckduckgo.com/?q=' + encodeURIComponent(address.trim())
  if (engine === 'Bing')
    return 'https://www.bing.com/search?q=' + encodeURIComponent(address.trim())

  return normalizeBrowserUrl(address)
}

export function remember(id: string, input: string) {
  const url = cleanUrl(input)

  if (!url) return
  const data = library(id)
  const entry = { url, label: new URL(url).host }

  data.history = [entry, ...data.history.filter((link) => link.url !== url)].slice(0, 150)
  saveLibrary(id, data)
}

export function previewLinks(existing: Link[], rows: { url?: string; label?: string }[]) {
  const seen = new Set(existing.map((link) => link.url))
  const links: Link[] = []
  let duplicates = 0,
    skipped = 0

  for (const row of rows) {
    const url = typeof row?.url === 'string' && cleanUrl(row.url)

    if (!url || links.length >= 2000) {
      skipped++
      continue
    }
    if (seen.has(url)) {
      duplicates++
      continue
    }
    seen.add(url)
    const label = typeof row.label === 'string' ? row.label.trim().slice(0, 100) : ''

    links.push({ url, label: label || new URL(url).host })
  }

  return { links, duplicates, skipped }
}

/** Parse as inert template content. No remote icons, scripts or page markup are inserted into the app. */
export function readLinks(contents: string, history: boolean) {
  if (history) {
    const data: unknown = JSON.parse(contents)
    const rows = Array.isArray(data) ? data : (data as Record<string, unknown>)['Browser History']

    if (!Array.isArray(rows)) throw new Error('Invalid history')

    return (rows as { title?: string; url?: string }[]).map((item) => ({
      label: item?.title,
      url: item?.url,
    }))
  }
  const fragment = document.createElement('template')

  fragment.innerHTML = contents

  return [...fragment.content.querySelectorAll('a')].map((link) => {
    const folder = link.closest('dl')?.previousElementSibling
    const parent = folder?.tagName === 'H3' ? (folder.textContent ?? '') + ' / ' : ''

    return { url: link.getAttribute('href') ?? '', label: parent + (link.textContent ?? '') }
  })
}

export function exportBookmarks(links: Link[]) {
  const dl = document.createElement('dl')

  for (const link of links) {
    const url = cleanUrl(link.url)

    if (!url) continue
    const a = document.createElement('a')

    a.href = url
    a.textContent = link.label
    dl.appendChild(document.createElement('dt')).append(a)
  }
  const file = new Blob(
    ['<!DOCTYPE NETSCAPE-Bookmark-file-1><meta charset="utf-8">', dl.outerHTML],
    { type: 'text/html' },
  )
  const a = document.createElement('a')

  a.href = URL.createObjectURL(file)
  a.download = 'bookmarks.html'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
