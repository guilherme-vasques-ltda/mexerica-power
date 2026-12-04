import { afterEach, describe, expect, test } from 'bun:test'

import { isCloudFederationConnectorAvailable, mexericaCloudFederation } from './cloud-federation'
import { requireCloudFederation } from './cloud-federation-guard'

afterEach(() => {
  mexericaCloudFederation.enabled = false
})

describe('AWS and Tailscale by OIDC federation', () => {
  test('are off by default: AWS is not offered and a federated bind is refused', () => {
    expect(mexericaCloudFederation.enabled).toBe(false)
    expect(isCloudFederationConnectorAvailable('aws')).toBe(false)
    expect(() => requireCloudFederation()).toThrow(
      expect.objectContaining({ status: 403, code: 'connector_unavailable' }),
    )
  })

  test('other connectors, Tailscale with its own client secret among them, stay offered', () => {
    for (const provider of ['tailscale', 'gcp', 'azure', 'volcengine'])
      expect(isCloudFederationConnectorAvailable(provider)).toBe(true)
  })

  test('switched on, both come back', () => {
    mexericaCloudFederation.enabled = true
    expect(isCloudFederationConnectorAvailable('aws')).toBe(true)
    expect(() => requireCloudFederation()).not.toThrow()
  })
})
