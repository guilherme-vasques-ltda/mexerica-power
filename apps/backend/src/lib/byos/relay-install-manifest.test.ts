import { describe, expect, it } from 'bun:test'

import { renderRelayInstallManifest } from '@/lib/byos/relay-install-manifest'

describe('renderRelayInstallManifest', () => {
  it('leaves no placeholder behind', () => {
    const manifest = renderRelayInstallManifest({
      agentEndpoint: 'relay.nuphos.ai:8444',
      agentToken: 'nr1_token',
    })

    for (const placeholder of [
      'RELAY_ENDPOINT_PLACEHOLDER',
      'RELAY_TOKEN_PLACEHOLDER',
      'IMAGE_PLACEHOLDER',
    ]) {
      expect(manifest).not.toContain(placeholder)
    }
    expect(manifest).toContain('automountServiceAccountToken: false')
    expect(manifest).toContain('readOnlyRootFilesystem: true')
    // No inbound surface: the pod must never grow a Service or a container port.
    expect(manifest).not.toContain('kind: Service')
    expect(manifest).not.toContain('containerPort')
  })
})
