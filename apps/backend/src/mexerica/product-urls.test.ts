import { describe, expect, test } from 'bun:test'

import { buildNuphosLinksMessage } from '@/routes/agent/chat-system-messages'
import { posthogClientMetadata } from '@/lib/byos/posthog-oauth'

describe('Mexerica addresses the bot and OAuth clients see', () => {
  test('the bot links to the Mexerica web app, never to nuphos.ai', () => {
    for (const nativeClaudeSkills of [false, true]) {
      const message = buildNuphosLinksMessage('t1', { nativeClaudeSkills })

      expect(message).toContain('The canonical Mexerica web URL is https://web.mexerica.app.')
      expect(message).not.toContain('nuphos.ai')
    }
  })

  test('PostHog sees the Mexerica name, site and icon', () => {
    const metadata = posthogClientMetadata(
      { clientId: 'c', redirectUri: 'https://api.example.test/cb' } as never,
      ['read'],
    )

    expect(metadata).toMatchObject({
      client_name: 'Mexerica',
      client_uri: 'https://www.mexerica.app',
      logo_uri: 'https://www.mexerica.app/assets/apple-touch-icon-180.png',
    })
  })
})
