// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const LEGAL_TERMS_VERSION = '2026-12-19'
export const LEGAL_PRIVACY_VERSION = '2026-12-19'
export const LEGAL_CONSENT_SUPPORT = { 'x-mexerica-legal-consent': '1' }

/** Sent to every window when requests stop for the missing acceptance, and when they resume. */
export const LEGAL_CONSENT_CHANGED = 'mexerica:legalConsentChanged'

export type LegalDocId = 'terms' | 'privacy'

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

export type LegalConsentUpdateInput = {
  terms?: { version: string; accepted: boolean }
  privacy?: { version: string; accepted: boolean }
}

export type LegalDocumentSection = {
  heading?: string
  paragraphs: string[]
}

export type LegalDocumentPayload = {
  doc: LegalDocId
  version: string
  url: string
  title: string
  updatedLabel: string | null
  sections: LegalDocumentSection[]
  unavailable?: boolean
}

export type LegalConsentReadResult =
  { supported: true; status: LegalConsentStatus } | { supported: false }

export type LegalConsentWindowApi = {
  mexericaLegalConsentRead(): Promise<LegalConsentReadResult>
  mexericaLegalConsentSave(input: LegalConsentUpdateInput): Promise<LegalConsentStatus>
  mexericaLegalDocumentRead(doc: LegalDocId, lang?: string): Promise<LegalDocumentPayload>
  onMexericaLegalConsentChanged(listener: () => void): () => void
}
