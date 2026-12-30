// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const SAVED_PAGE_CATEGORY = 'Links'
const MAX_LINK = 4_096
const CREDENTIAL_PARAM =
  /^(?:access[-_]?token|refresh[-_]?token|id[-_]?token|token|password|secret|api[-_]?key|key|code|authorization|auth|signature|sig|x-amz-.+|x-goog-.+)$/iu

/** Keep addresses that identify distinct pages, while excluding credential-bearing URLs. */
export function savedPageUrl(raw: string | undefined): URL | null {
  if (!raw || raw.length > MAX_LINK || !URL.canParse(raw)) return null
  const url = new URL(raw)

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
  const fragment = new URLSearchParams(url.hash.slice(1).split('?').at(-1))

  for (const key of [...url.searchParams.keys(), ...fragment.keys()]) {
    if (CREDENTIAL_PARAM.test(key)) return null
  }

  return url
}

/** Draft a request only for HTTPS names that could be publicly reachable. */
export function maySummarizePage(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/u, '')

  return (
    url.protocol === 'https:' &&
    host.includes('.') &&
    !/^(?:[\d.]+|\[.+\])$/u.test(host) &&
    !/\.(?:localhost|local|internal|intranet|lan|test|example|invalid|home\.arpa)$/u.test(host)
  )
}

/** Standard UUID with app-defined bits. Notes already scopes this ID to each account and team. */
export async function savedPageId(url: URL): Promise<string> {
  const seed = new TextEncoder().encode(`mexerica-notes-saved-page-v1:${url.href}`)
  const result = await crypto.subtle.digest('SHA-256', seed)
  const bytes = new DataView(result)

  bytes.setUint8(6, (bytes.getUint8(6) & 0x0f) | 0x80)
  bytes.setUint8(8, (bytes.getUint8(8) & 0x3f) | 0x80)
  const hex = Array.from(new Uint8Array(result, 0, 16), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
