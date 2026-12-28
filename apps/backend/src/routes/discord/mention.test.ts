import { describe, expect, test } from 'bun:test'

import { isDirectDiscordMention } from './mention'

import type { DiscordMessageCreate } from './mention'

describe('Discord mention admission shape', () => {
  test('uses structured mention IDs rather than matching display text', () => {
    const event: DiscordMessageCreate = {
      id: '123456789012345678',
      guild_id: '223456789012345678',
      channel_id: '323456789012345678',
      content: '@Nuphos investigate',
      author: { id: '423456789012345678' },
      mentions: [],
    }

    expect(isDirectDiscordMention(event, '523456789012345678')).toBe(false)
    event.mentions = [{ id: '523456789012345678' }]
    expect(isDirectDiscordMention(event, '523456789012345678')).toBe(true)
  })
})
