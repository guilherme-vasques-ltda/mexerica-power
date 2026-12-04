/**
 * Connecting AWS through an OIDC role and Tailscale through an OIDC trust
 * credential. Their setup steps tell the person to trust the upstream product's
 * domain as the issuer, so both stay off, here and in the desktop app, until
 * those steps name this server's own issuer.
 */
export const mexericaCloudFederation = { enabled: false }

export const CLOUD_FEDERATION_UNAVAILABLE = 'This connection is not available on this server yet.'

/** Whether a connector whose only setup is OIDC federation may be offered. */
export function isCloudFederationConnectorAvailable(provider: string): boolean {
  return mexericaCloudFederation.enabled || provider !== 'aws'
}
