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

export type MetaPdfAvailability = { destination: MetaPdfDestination; expiresAt: number }
export type MetaPdfReply<T> = { ok: true; value: T } | { ok: false; issue: MetaPdfIssue }
type Team = { teamId: string }
type Approval = Team & { approvalId: string }

export type MetaPdfWindowApi = {
  connection(teamId: string): Promise<MetaPdfConnectionView>
  connect(
    input: Team & { key: string; payerLabel: string },
  ): Promise<MetaPdfReply<MetaPdfConnectionView>>
  revoke(input: Team & { revision: string }): Promise<MetaPdfReply<null>>
  test(teamId: string): Promise<MetaPdfReply<MetaPdfAvailability>>
  available(teamId: string): Promise<MetaPdfAvailability | null>
  preview(input: Team & { question: string }): Promise<MetaPdfReply<MetaPdfOffer>>
  run(input: Approval): Promise<MetaPdfReply<MetaPdfResult>>
  discard(input: Approval): Promise<MetaPdfReply<null>>
}

export type MetaPdfIssue =
  | 'unavailable'
  | 'invalid_media'
  | 'protected_pdf'
  | 'page_limit'
  | 'cost_unverified'
  | 'consent_required'
  | 'cancelled'
  | 'delivery_unknown'
  | 'failed'
