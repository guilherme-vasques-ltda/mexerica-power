import { locale } from '../../i18n'

/** What the server keeps about a Google connection's professional-use declaration (MEP-1466). */
export type GoogleAccessState = {
  status: 'unavailable' | 'missing' | 'declared' | 'revoked' | 'outdated'
  revision?: string
  termsVersion: string
  declaredAt?: string
  revokedAt?: string
  billing: 'unknown' | 'declared-active' | 'verified-active' | 'verified-inactive'
  privateAllowed: boolean
}

export type GoogleAccessDeclaration = {
  revision?: string
  termsVersion: string
  projectId: string
  countryCode: string
  professional: true
  adult: true
  regionEligible: true
  billingActive?: boolean
}

export type GoogleAccessWindowApi = {
  googleAccessRead(teamId: string, connectionId: string): Promise<GoogleAccessState>
  googleAccessDeclare(
    teamId: string,
    connectionId: string,
    declaration: GoogleAccessDeclaration,
  ): Promise<GoogleAccessState>
  googleAccessRevoke(
    teamId: string,
    connectionId: string,
    change: { revision?: string },
  ): Promise<GoogleAccessState>
}

export const googleAccessApi = () => window.api as unknown as GoogleAccessWindowApi

/** Hidden keeps the connection exactly as before; ask offers the declaration; declared shows it. */
export function googleAccessView(
  state: GoogleAccessState | undefined,
): 'hidden' | 'ask' | 'declared' {
  if (!state || state.status === 'unavailable') return 'hidden'

  return state.status === 'declared' ? 'declared' : 'ask'
}

/** Google Cloud project IDs: 6 to 30 lowercase letters, digits or hyphens, starting with a letter. */
export const validProjectId = (id: string) => /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)

const NOT_COUNTRIES = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ'])

/** Every current two-letter country or region the runtime names (old aliases such as SU left out),
 * sorted by its name in the language. */
export function countryOptions(language: string = locale): { value: string; label: string }[] {
  let names: Intl.DisplayNames

  try {
    names = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' })
  } catch {
    return []
  }
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const out: { value: string; label: string }[] = []

  for (const a of letters)
    for (const b of letters) {
      const code = a + b
      const current =
        !NOT_COUNTRIES.has(code) && new Intl.Locale(`und-${code}`).maximize().region === code
      const label = current ? names.of(code) : undefined

      if (label && label !== code) out.push({ value: code, label })
    }

  return out.sort((x, y) => x.label.localeCompare(y.label, language))
}

export function shownDate(iso: string | undefined, language: string = locale): string {
  const date = iso ? new Date(iso) : undefined

  if (!date || Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date)
}
