import { bool, boundedInt, optional } from './env'

/** Where the management area trusts Cloudflare Access proofs from; null until every value is set. */
export type GestaoAccessSettings = {
  /** The Access team domain, e.g. https://<team>.cloudflareaccess.com, which signs every proof. */
  issuer: string
  /** The Access application in front of the panel: proves which operator is asking. */
  operatorAudience: string
  /** The Access application in front of the private entry: proves the request came through it. */
  serviceAudience: string
  /** The service token the panel's Worker presents; its proof carries this as `common_name`. */
  serviceClientId: string
}

const withoutTrailingSlash = (value: string | undefined) =>
  value?.endsWith('/') ? value.slice(0, -1) : value

/**
 * The management area for the server's own operators (MEP-557). Off unless set, self-hosted
 * servers included; on, it still refuses every request until the Access settings are complete.
 */
export function mexericaGestaoConfig() {
  const issuer = withoutTrailingSlash(optional('MEXERICA_GESTAO_ACCESS_ISSUER'))
  const operatorAudience = optional('MEXERICA_GESTAO_OPERATOR_AUDIENCE')
  const serviceAudience = optional('MEXERICA_GESTAO_SERVICE_AUDIENCE')
  const serviceClientId = optional('MEXERICA_GESTAO_SERVICE_CLIENT_ID')
  const access: GestaoAccessSettings | null =
    issuer && operatorAudience && serviceAudience && serviceClientId
      ? { issuer, operatorAudience, serviceAudience, serviceClientId }
      : null

  return {
    enabled: bool('MEXERICA_GESTAO_ENABLED', false),
    /** The private entry's own port; only the tunnel reaches it, never the public API's port. */
    port: boundedInt('MEXERICA_GESTAO_PORT', 3010, { min: 1, max: 65_535 }),
    access,
  }
}
