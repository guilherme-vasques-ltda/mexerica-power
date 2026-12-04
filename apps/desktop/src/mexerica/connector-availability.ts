import { isMexericaConnectorAvailable as isConnectorOn } from '../../../backend/src/mexerica/connector-availability.ts'
import { isCloudFederationConnectorAvailable } from '../../../backend/src/mexerica/cloud-federation.ts'

export { mexericaCloudFederation } from '../../../backend/src/mexerica/cloud-federation.ts'

export function isMexericaConnectorAvailable(provider: string): boolean {
  return isConnectorOn(provider) && isCloudFederationConnectorAvailable(provider)
}
