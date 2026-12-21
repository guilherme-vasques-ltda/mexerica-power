import { describe, expect, test } from 'bun:test'

import { providerAvailable } from './availability'
import { verifyProvider } from './oauth'
import { checkBody } from './policy'
import { metadataOf } from './provider.fixture'
import { OFFICIAL_MCP_PROVIDERS } from './providers'

import type { OAuthFetch } from './oauth'
import type { OfficialMcpProvider } from './providers'

const keepa = OFFICIAL_MCP_PROVIDERS.keepa

const json = (body: unknown, status = 200) => Response.json(body, { status })
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const rpc = (method: string, params?: unknown, id: number | null = 1) => ({
  jsonrpc: '2.0',
  id,
  method,
  ...(params === undefined ? {} : { params }),
})
const toolCall = (name: string, id = 2) => rpc('tools/call', { name, arguments: {} }, id)

function serving(
  provider: OfficialMcpProvider,
  change: (meta: ReturnType<typeof metadataOf>) => void = () => {},
) {
  const meta = metadataOf(provider)

  change(meta)

  return (async (url: string) => {
    if (url === provider.protectedResourceMetadata) return json(meta.prm)
    if (url === provider.authorizationServerMetadata) return json(meta.as)

    return json({}, 404)
  }) as OAuthFetch
}

describe('Keepa provider', () => {
  test('pins the endpoints and scope published at keepa.com/api-docs/mcp.html', () => {
    expect(keepa).toMatchObject({
      resource: 'https://keepa.com/mcp',
      protectedResourceMetadata: 'https://keepa.com/.well-known/oauth-protected-resource/mcp',
      authorizationServerMetadata: 'https://keepa.com/.well-known/oauth-authorization-server',
      issuer: 'https://keepa.com',
      authorize: 'https://keepa.com/oauth/authorize',
      token: 'https://keepa.com/oauth/token',
      register: 'https://keepa.com/oauth/register',
      revoke: 'https://keepa.com/oauth/revoke',
      issInResponse: true,
      scopes: ['mcp'],
      broadOnly: true,
    })
  })

  test('accepts the published metadata and refuses one that moves the token endpoint', async () => {
    await verifyProvider(keepa, serving(keepa))
    await expect(
      verifyProvider(
        keepa,
        serving(keepa, (meta) => {
          meta.as.token_endpoint = 'https://attacker.example/oauth/token'
        }),
      ),
    ).rejects.toThrow()
  })

  test('is not offered while no read tool is classified, even when enabled and listed', () => {
    const settings = { enabled: true, providers: ['keepa'] } as Parameters<
      typeof providerAvailable
    >[1]

    expect(providerAvailable(keepa, settings)).toBe(false)
  })

  test('negotiation and listing pass, but every tool call is refused while unclassified', () => {
    expect(checkBody(keepa, bytes(rpc('initialize', {})))).toEqual({ allowed: true, calls: 0 })
    expect(checkBody(keepa, bytes(rpc('tools/list', {})))).toEqual({ allowed: true, calls: 0 })
    expect(checkBody(keepa, bytes(toolCall('fixture_read_item')))).toMatchObject({
      allowed: false,
    })
  })

  test('classifying the read tools does not offer Keepa: off by default, and no seal means no offer', () => {
    expect(providerAvailable(keepa, { enabled: false, providers: [] } as never)).toBe(false)
    expect(
      providerAvailable(keepa, {
        enabled: true,
        providers: ['keepa'],
        encryptionKey: undefined,
        encryptionKeyPrevious: undefined,
        encryptionKeyId: 'default',
      } as never),
    ).toBe(false)
  })

  test('the classified read tools pass and the four tools with effects are refused', () => {
    for (const name of ['get_products', 'search_products', 'tracking_list', 'get_token_status']) {
      expect(checkBody(keepa, bytes(toolCall(name)))).toEqual({ allowed: true, calls: 1 })
    }
    for (const name of [
      'tracking_add',
      'tracking_remove',
      'tracking_set_webhook',
      'tracking_get_notifications',
    ]) {
      expect(checkBody(keepa, bytes(toolCall(name)))).toMatchObject({ allowed: false })
    }
  })

  test('a read tool classified for a test server passes; a write tool and a mixed batch do not', () => {
    const classified: OfficialMcpProvider = {
      ...keepa,
      readTools: new Set(['fixture_read_item']),
    }

    expect(checkBody(classified, bytes(toolCall('fixture_read_item')))).toEqual({
      allowed: true,
      calls: 1,
    })
    expect(checkBody(classified, bytes(toolCall('fixture_write_item')))).toMatchObject({
      allowed: false,
    })
    expect(
      checkBody(
        classified,
        bytes([toolCall('fixture_read_item', 3), toolCall('fixture_write_item', 4)]),
      ),
    ).toMatchObject({ allowed: false, id: null })
  })
})
