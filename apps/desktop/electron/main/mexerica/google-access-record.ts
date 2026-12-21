import { randomUUID } from 'node:crypto'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../shared/mexerica/google-access.ts'

import type { GoogleAccessDeclaration } from '../../../shared/mexerica/google-access.ts'

type Receipt = {
  version: 1
  credentialRevision: string
  revision: string
  termsVersion: string
  at: string
}
type Declaration = {
  projectId: string
  countryCode: string
  professional: true
  adult: true
  regionEligible: true
  billingActive?: boolean
}
export type GoogleRecord = Receipt &
  (({ status: 'declared' } & Declaration) | { status: 'revoked' })
export type BillingRecord = {
  checkedAt: number
  state: 'active' | 'inactive'
  credential: string
}
export type CredentialProject = { credentialRevision: string; project: string }

const region = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
const country = (code: unknown): code is string =>
  typeof code === 'string' &&
  /^[A-Z]{2}$/u.test(code) &&
  code !== 'ZZ' &&
  region.of(code) !== undefined
const project = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(id)
const stamp = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
const reference = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length < 256
const revision = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
const readObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export const rejected = () => new Error('Google access declaration rejected')

function storedObject(raw: string) {
  try {
    return readObject(JSON.parse(raw))
  } catch {
    throw rejected()
  }
}

function flags(row: Record<string, unknown>) {
  return row.professional === true && row.adult === true && row.regionEligible === true
}

function declaration(row: Record<string, unknown>): Declaration | null {
  const { countryCode, projectId, billingActive } = row

  if (!country(countryCode) || !project(projectId) || !flags(row)) return null
  if (billingActive !== undefined && typeof billingActive !== 'boolean') return null

  return {
    countryCode,
    projectId,
    professional: true,
    adult: true,
    regionEligible: true,
    ...(billingActive !== undefined && { billingActive }),
  }
}

export function parseDeclaration(value: unknown): GoogleAccessDeclaration {
  const row = readObject(value)
  const { termsVersion, revision: expected } = row
  const permission = declaration(row)

  if (termsVersion !== GOOGLE_ACCESS_TERMS_VERSION || !revision(expected) || !permission)
    throw rejected()

  return { ...permission, revision: expected, termsVersion }
}

export function parseRevocation(value: unknown): string {
  const expected = readObject(value).revision

  if (!revision(expected)) throw rejected()

  return expected
}

export function parseRecord(raw: string | null): GoogleRecord | undefined {
  if (raw === null) return
  const row = storedObject(raw)
  const { version, status, credentialRevision, revision: id, termsVersion, at } = row

  if (
    version !== 1 ||
    !reference(credentialRevision) ||
    !reference(id) ||
    !reference(termsVersion) ||
    !stamp(at)
  )
    throw rejected()
  const receipt = { version, credentialRevision, revision: id, termsVersion, at } as const

  if (status === 'revoked') return { ...receipt, status }
  const permission = declaration(row)

  if (status === 'declared' && permission) return { ...receipt, status, ...permission }
  throw rejected()
}

export function makeRecord(
  credentialRevision: string,
  at: number,
  input?: GoogleAccessDeclaration,
): GoogleRecord {
  const receipt = {
    version: 1,
    credentialRevision,
    revision: randomUUID(),
    termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
    at: new Date(at).toISOString(),
  } as const

  if (!input) return { ...receipt, status: 'revoked' }
  const { revision: _revision, termsVersion: _terms, ...permission } = input

  return { ...receipt, status: 'declared', ...permission }
}

export function parseBilling(raw: string | null): BillingRecord | undefined {
  if (raw === null) return
  const row = storedObject(raw)
  const { checkedAt, state, credential, version } = row

  if (
    version !== 1 ||
    (state !== 'active' && state !== 'inactive') ||
    !reference(credential) ||
    typeof checkedAt !== 'number' ||
    !Number.isSafeInteger(checkedAt)
  )
    throw rejected()

  return { checkedAt, state, credential }
}

export function parseCredentialProject(raw: string | null): CredentialProject | undefined {
  if (raw === null) return
  const { version, credentialRevision, project: tag } = storedObject(raw)

  if (version !== 1 || !reference(credentialRevision) || !revision(tag)) throw rejected()

  return { credentialRevision, project: tag }
}
