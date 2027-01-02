import { isMexericaConnectorAvailable as isConnectorOn } from '../../../backend/src/mexerica/connector-availability.ts'
import {
  isCloudFederationConnectorAvailable,
  mexericaCloudFederation,
} from '../../../backend/src/mexerica/cloud-federation.ts'

export { mexericaCloudFederation } from '../../../backend/src/mexerica/cloud-federation.ts'

/** The origin's WhatsApp connector stays off: our own WhatsApp bridge is the one offered. */
const HIDDEN_CONNECTORS: readonly string[] = ['whatsapp']

export function isMexericaConnectorAvailable(provider: string): boolean {
  return (
    !HIDDEN_CONNECTORS.includes(provider) &&
    isConnectorOn(provider) &&
    isCloudFederationConnectorAvailable(provider)
  )
}

/** Whether the toolbar offers to bind another identity: AWS binds only by OIDC role. */
export function isBindAnotherOffered(provider: string): boolean {
  return provider !== 'aws' || isMexericaConnectorAvailable('aws')
}

/** Tailscale starts on OIDC only while federation is on; otherwise on the OAuth client secret. */
export const tailscaleFederatedDefault = (): boolean => mexericaCloudFederation.enabled
