import { describe, expect, test } from 'bun:test'

import { DEFAULT_SETTINGS } from './settings'
import { requestedTool, whatsappReplyAsksFirst } from './reply-approval'

import type { WhatsappNumber } from './numbers'

const call = (title: string, rawInput: unknown = {}) => ({ toolCallId: 't1', title, rawInput })
const numbers = (sendMode: 'ask' | 'auto' | null) => ({
  get: async () =>
    sendMode
      ? ({ settings: { ...DEFAULT_SETTINGS, sendMode } } as unknown as WhatsappNumber)
      : null,
})

describe('a WhatsApp reply in "ask first"', () => {
  test('is read as the tool it runs, also through the dispatcher', () => {
    expect(requestedTool(call('mcp__nuphos-tools__whatsapp_reply'))).toBe('whatsapp_reply')
    expect(
      requestedTool(
        call('mcp__nuphos-tools__nuphos_tool', { tool: 'whatsapp_reply', arguments: {} }),
      ),
    ).toBe('whatsapp_reply')
    expect(requestedTool(call('Bash'))).toBeNull()
  })

  test('waits for the owner even in Full Access; other tools and "on its own" do not', async () => {
    const reply = call('mcp__nuphos-tools__whatsapp_reply')

    expect(await whatsappReplyAsksFirst('bot', reply, undefined, numbers('ask'))).toBe(true)
    expect(await whatsappReplyAsksFirst('bot', reply, undefined, numbers(null))).toBe(true)
    expect(await whatsappReplyAsksFirst('bot', reply, undefined, numbers('auto'))).toBe(false)
    expect(
      await whatsappReplyAsksFirst(
        'bot',
        call('mcp__nuphos-tools__channel_post'),
        undefined,
        numbers('ask'),
      ),
    ).toBe(false)
    expect(await whatsappReplyAsksFirst('bot', reply, undefined, null)).toBe(false)
  })
})
