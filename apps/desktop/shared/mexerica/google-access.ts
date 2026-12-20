// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const GOOGLE_ACCESS_TERMS_VERSION = '2026-12-20.1'

export type GoogleAccessDeclaration = {
  revision: string
  termsVersion: string
  projectId: string
  countryCode: string
  professional: true
  adult: true
  regionEligible: true
  billingActive?: boolean
}

export type GoogleAccessView = {
  status: 'unavailable' | 'missing' | 'declared' | 'revoked' | 'outdated'
  revision?: string
  termsVersion: string
  declaredAt?: string
  revokedAt?: string
  billing: 'unknown' | 'declared-active' | 'verified-active' | 'verified-inactive'
  privateAllowed: boolean
}

export type GoogleAccessApi = {
  googleAccessRead(teamId: string, connectionId: string): Promise<GoogleAccessView>
  googleAccessDeclare(
    teamId: string,
    connectionId: string,
    declaration: GoogleAccessDeclaration,
  ): Promise<GoogleAccessView>
  googleAccessRevoke(
    teamId: string,
    connectionId: string,
    request: { revision: string },
  ): Promise<GoogleAccessView>
}
