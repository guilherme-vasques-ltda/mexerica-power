/** Why a sign-in did not finish, from the code the server or the provider sent. */
export type OfficialMcpError =
  | 'cancelled'
  | 'expired'
  | 'broad_consent'
  | 'one_project'
  | 'unavailable'
  | 'too_many'
  | 'bots_changed'
  | 'failed'

const ERRORS: Record<string, OfficialMcpError> = {
  access_denied: 'cancelled',
  official_mcp_not_ready: 'expired',
  official_mcp_not_found: 'expired',
  official_mcp_broad_consent: 'broad_consent',
  official_mcp_one_project: 'one_project',
  official_mcp_unavailable: 'unavailable',
  official_mcp_too_many: 'too_many',
  connection_policy_changed: 'bots_changed',
}

export const officialMcpError = (code: string | undefined): OfficialMcpError =>
  code && Object.hasOwn(ERRORS, code) ? ERRORS[code] : 'failed'
