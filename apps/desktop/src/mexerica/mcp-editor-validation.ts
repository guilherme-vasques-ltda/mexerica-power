import type { Draft } from '../views/connector-info/mcpServerEditorDraft'

const reservedHeader =
  /^(host|content-length|content-type|transfer-encoding|connection|user-agent|accept-encoding)$/i

export function invalidMcpProbeField(draft: Draft): 'url' | 'headers' | null {
  const raw = draft.url.trim()

  if (raw.length > 2048 || !/^https?:\/\//i.test(raw) || !URL.canParse(raw)) return 'url'
  const url = new URL(raw)

  if (url.username || url.password || url.search || url.hash) return 'url'

  return invalidHeaders(draft.headers)
}

export function invalidMcpField(draft: Draft) {
  const name = draft.name.trim()

  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) return 'name'
  if (/^nuphos-(credentials|tools|desktop)(_|$)/i.test(name)) return 'reserved'

  return invalidMcpProbeField(draft)
}

function invalidHeaders(headers: Draft['headers']) {
  const names = new Set<string>()

  for (const header of headers) {
    const key = header.name.trim().toLowerCase()

    if (!key && !header.value && !header.saved) continue
    if (
      !/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(header.name.trim()) ||
      reservedHeader.test(key) ||
      names.has(key) ||
      names.size >= 10 ||
      (!header.saved && !header.value) ||
      header.value.length > 4096 ||
      /[\r\n\0]/.test(header.value)
    )
      return 'headers'
    names.add(key)
  }

  return null
}
