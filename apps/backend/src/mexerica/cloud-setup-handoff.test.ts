import { expect, test } from 'bun:test'

import { compactTranscriptLine } from '@/lib/agent/db/transcript-read'
import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'
import { getFirstTranscriptMessage, normalizeTranscriptMessages } from '@/routes/agent/transcript'

import type { UIMessage } from 'ai'

const visible = 'Connect my Huawei Cloud account to Mexerica.'
const handoff = {
  type: 'cloud-setup-handoff',
  provider: 'huawei',
  teamId: 'team-1',
  probe: { installed: true, command: 'hcloud', path: '/usr/local/bin/hcloud' },
  device: { deviceId: 'device-1', label: 'My laptop' },
}
const parts = [{ type: 'text', text: visible }, handoff]
const hidden = ['team-1', 'device-1', '/usr/local/bin/hcloud', 'hcloud', 'cloud-setup-handoff']

test('the server stores the unknown part untouched and titles the chat from the visible line', () => {
  const [stored] = normalizeTranscriptMessages([{ id: 'm1', role: 'user', parts }])

  expect(stored?.parts).toEqual(parts)
  expect(getFirstTranscriptMessage(stored ? [stored] : [], 'fallback')).toBe(visible)
})

test('a conversation read back for the bot or a reader carries the visible line and none of the part', () => {
  const messages = [
    { id: 'm1', role: 'user', parts },
    { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Checking your sign-in.' }] },
    { id: 'm3', role: 'user', parts: [{ type: 'text', text: 'Continue.' }] },
  ] as UIMessage[]
  const preamble = previewHistoryPreamble(messages) ?? ''
  const line = compactTranscriptLine({ index: 0, role: 'user', parts, messageId: 'm1' })

  expect(preamble).toContain(visible)
  expect(line).toContain(visible)
  for (const secret of hidden) {
    expect(preamble).not.toContain(secret)
    expect(line).not.toContain(secret)
  }
})
