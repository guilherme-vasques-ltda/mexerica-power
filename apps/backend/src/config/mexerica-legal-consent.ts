/** The Terms and Privacy Policy this build already asks for. */
export const BUILT_IN_LEGAL_VERSION = '2026-12-30'

/**
 * The server can ask for a later version once the new text is on the site, without a new build.
 * It never asks for an earlier one, and refuses to start with a date it cannot read.
 */
export function legalConsentVersion(value: string | undefined): string {
  const asked = value?.trim()

  if (!asked) return BUILT_IN_LEGAL_VERSION
  const [day = '', revision] = asked.split('.')
  const time = Date.parse(`${day}T00:00:00Z`)

  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(day) ||
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== day ||
    (revision !== undefined && !/^[1-9]$/u.test(revision)) ||
    asked.split('.').length > 2
  )
    throw new TypeError('MEXERICA_LEGAL_CONSENT_VERSION must be a date such as 2027-01-02')

  return asked > BUILT_IN_LEGAL_VERSION ? asked : BUILT_IN_LEGAL_VERSION
}
