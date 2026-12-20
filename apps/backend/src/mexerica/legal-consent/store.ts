// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'

export type LegalDocId = 'terms' | 'privacy'

export type StoredLegalDocConsent = {
  version: string
  accepted: boolean
  acceptedAt?: Date
  updatedAt: Date
}

export type StoredLegalConsent = {
  terms?: StoredLegalDocConsent
  privacy?: StoredLegalDocConsent
}

export type LegalDocStatus = {
  requiredVersion: string
  version: string | null
  accepted: boolean
  acceptedAt: string | null
  updatedAt: string | null
}

export type LegalConsentStatus = {
  version: string
  terms: LegalDocStatus
  privacy: LegalDocStatus
  allAccepted: boolean
}

export const LEGAL_TERMS_VERSION = '2026-12-19'
export const LEGAL_PRIVACY_VERSION = '2026-12-19'
export const LEGAL_CONSENT_VERSION = '2026-12-19'

const SHOWN_LEGAL_VERSIONS = [LEGAL_CONSENT_VERSION] as const
const VALID_DOC_VERSIONS: Record<LegalDocId, readonly string[]> = {
  terms: [LEGAL_TERMS_VERSION],
  privacy: [LEGAL_PRIVACY_VERSION],
}

export function legalConsentVersionHeader(
  get: (name: string) => string | undefined,
): string | undefined {
  return get('x-mexerica-legal-consent-version')
}

export function shownLegalConsentVersion(sent: unknown): string | undefined {
  return SHOWN_LEGAL_VERSIONS.find((version) => version === sent)
}

export function formatLegalDocStatus(
  saved: StoredLegalDocConsent | undefined,
  requiredVersion: string,
): LegalDocStatus {
  const accepted = Boolean(saved?.accepted && saved.version >= requiredVersion)

  return {
    requiredVersion,
    version: saved?.version ?? null,
    accepted,
    acceptedAt: accepted && saved?.acceptedAt ? saved.acceptedAt.toISOString() : null,
    updatedAt: saved?.updatedAt ? saved.updatedAt.toISOString() : null,
  }
}

export function buildLegalConsentStatus(saved: StoredLegalConsent | undefined): LegalConsentStatus {
  const terms = formatLegalDocStatus(saved?.terms, LEGAL_TERMS_VERSION)
  const privacy = formatLegalDocStatus(saved?.privacy, LEGAL_PRIVACY_VERSION)

  return {
    version: LEGAL_CONSENT_VERSION,
    terms,
    privacy,
    allAccepted: terms.accepted && privacy.accepted,
  }
}

export async function readLegalConsent(userId: string): Promise<LegalConsentStatus> {
  const user = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { legalConsent: 1 } },
  )

  if (!user) throw new AppError(401, 'unauthorized', 'Account is no longer available')

  return buildLegalConsentStatus(user.legalConsent)
}

type DocInput = { version?: unknown; accepted?: unknown }

function parseDocInput(
  doc: LegalDocId,
  raw: unknown,
): { version: string; accepted: boolean } | null {
  if (raw === undefined) return null
  if (!raw || typeof raw !== 'object') {
    throw new AppError(400, 'invalid_legal_consent', `Invalid ${doc} consent payload`)
  }
  const { version, accepted } = raw as DocInput
  const valid = VALID_DOC_VERSIONS[doc].find((v) => v === version)

  if (!valid || typeof accepted !== 'boolean') {
    throw new AppError(
      400,
      'invalid_legal_consent',
      'Review the current Terms of Service and Privacy Policy before continuing',
    )
  }

  return { version: valid, accepted }
}

function nextStoredDoc(
  prev: StoredLegalDocConsent | undefined,
  update: { version: string; accepted: boolean },
  now: Date,
): StoredLegalDocConsent {
  if (!update.accepted) {
    return { version: update.version, accepted: false, updatedAt: now }
  }
  const keepAcceptedAt = prev?.accepted && prev.version === update.version && prev.acceptedAt

  return {
    version: update.version,
    accepted: true,
    acceptedAt: keepAcceptedAt ? prev.acceptedAt : now,
    updatedAt: now,
  }
}

export async function saveLegalConsent(
  userId: string,
  input: unknown,
): Promise<LegalConsentStatus> {
  if (!input || typeof input !== 'object') {
    throw new AppError(400, 'invalid_legal_consent', 'Invalid legal consent payload')
  }
  const body = input as { terms?: unknown; privacy?: unknown }
  const termsUpdate = parseDocInput('terms', body.terms)
  const privacyUpdate = parseDocInput('privacy', body.privacy)

  if (!termsUpdate && !privacyUpdate) {
    throw new AppError(
      400,
      'invalid_legal_consent',
      'Specify terms and/or privacy consent to update',
    )
  }

  const user = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { legalConsent: 1 } },
  )

  if (!user) throw new AppError(401, 'unauthorized', 'Account is no longer available')

  const now = new Date()
  const $set: Record<string, StoredLegalDocConsent> = {}
  const merged: StoredLegalConsent = { ...user.legalConsent }

  if (termsUpdate) {
    const next = nextStoredDoc(user.legalConsent?.terms, termsUpdate, now)

    $set['legalConsent.terms'] = next
    merged.terms = next
  }
  if (privacyUpdate) {
    const next = nextStoredDoc(user.legalConsent?.privacy, privacyUpdate, now)

    $set['legalConsent.privacy'] = next
    merged.privacy = next
  }

  const result = await users().updateOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { $set },
  )

  if (!result.matchedCount) {
    throw new AppError(401, 'unauthorized', 'Account is no longer available')
  }

  return buildLegalConsentStatus(merged)
}
