export type MetaPdfDestination = {
  provider: 'meta'
  model: 'muse-spark-1.3'
  payerLabel: string
}

export type MetaPdfCoverage = { pages: number; textThrough: number; visualThrough: number }

export const metaPdfLimits = Object.freeze({ pages: 100, visualPages: 50 })

export type MetaPdfConnectionView =
  | { status: 'unavailable' | 'missing' }
  | { status: 'configured'; revision: string; payerLabel: string }

export type MetaPdfOffer = {
  approvalId: string
  expiresAt: number
  destination: MetaPdfDestination
  file: { id: string; name: string; bytes: number }
  question: string
  coverage: MetaPdfCoverage
  maxUsdMicros: number
}

export type MetaPdfSource = {
  page: number
  kind: 'text' | 'visual'
  excerpt: string
  verification: 'unverified'
}

export type MetaPdfResult = {
  text: string
  sources: MetaPdfSource[]
  coverage: MetaPdfCoverage
}

export type MetaPdfIssue =
  | 'unavailable'
  | 'invalid_media'
  | 'protected_pdf'
  | 'page_limit'
  | 'cost_unverified'
  | 'consent_required'
  | 'cancelled'
  | 'failed'
