// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  LEGAL_CONSENT_CHANGED,
  LEGAL_CONSENT_SUPPORT,
} from '../../shared/mexerica/legal-consent.ts'
import { broadcast } from '../agent/notify.ts'
import { readConfig } from '../auth/config.ts'
import { apiErrorMessage } from '../auth/web.ts'

import { onLegalConsentHold, releaseLegalConsent } from './legal-consent-hold.ts'

import type {
  LegalConsentReadResult,
  LegalConsentStatus,
  LegalConsentUpdateInput,
  LegalDocId,
  LegalDocumentPayload,
} from '../../shared/mexerica/legal-consent.ts'

async function requireAuthConfig(): Promise<{ api: string; token: string }> {
  const read = await readConfig()

  if (!read.token || !read.api) throw new Error('Please sign in again')

  return { api: read.api, token: read.token }
}

function authHeaders(token: string): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    ...LEGAL_CONSENT_SUPPORT,
  }
}

export async function readLegalConsent(): Promise<LegalConsentReadResult> {
  const { api, token } = await requireAuthConfig()
  const res = await fetch(`${api}/auth/legal-consent`, {
    method: 'GET',
    headers: authHeaders(token),
    signal: AbortSignal.timeout(20_000),
  })

  // Older self-hosted servers without /auth/legal-consent should not lock out signed-in users.
  if (res.status === 404) {
    releaseLegalConsent({ api, token })

    return { supported: false }
  }
  if (!res.ok) throw new Error(await apiErrorMessage(res))
  const status = (await res.json()) as LegalConsentStatus

  if (status.allAccepted) releaseLegalConsent({ api, token })

  return { supported: true, status }
}

export async function saveLegalConsent(
  input: LegalConsentUpdateInput,
): Promise<LegalConsentStatus> {
  const { api, token } = await requireAuthConfig()
  const res = await fetch(`${api}/auth/legal-consent`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(20_000),
  })

  if (!res.ok) throw new Error(await apiErrorMessage(res))
  const status = (await res.json()) as LegalConsentStatus

  if (status.allAccepted) releaseLegalConsent({ api, token })

  return status
}

// How often a held app asks whether the account accepted on another device.
const RECHECK_MS = 30_000
let recheck: ReturnType<typeof setInterval> | undefined

onLegalConsentHold((held) => {
  clearInterval(recheck)
  recheck = held
    ? setInterval(() => void readLegalConsent().catch(() => undefined), RECHECK_MS)
    : undefined
  broadcast(LEGAL_CONSENT_CHANGED, held)
})

export async function readLegalDocument(
  doc: LegalDocId,
  lang?: string,
): Promise<LegalDocumentPayload> {
  if (doc !== 'terms' && doc !== 'privacy') throw new Error('Invalid legal document')

  const { api, token } = await requireAuthConfig()
  const query = lang ? `?lang=${encodeURIComponent(lang)}` : ''
  const res = await fetch(`${api}/auth/legal-consent/document/${doc}${query}`, {
    method: 'GET',
    headers: authHeaders(token),
    signal: AbortSignal.timeout(15_000),
  })

  if (!res.ok) throw new Error(await apiErrorMessage(res))

  return (await res.json()) as LegalDocumentPayload
}

export const legalConsentChannels = {
  'mexerica:legalConsentRead': () => readLegalConsent(),
  'mexerica:legalConsentSave': (_e: unknown, input: LegalConsentUpdateInput) =>
    saveLegalConsent(input),
  'mexerica:legalDocumentRead': (_e: unknown, doc: LegalDocId, lang?: string) =>
    readLegalDocument(doc, lang),
}
