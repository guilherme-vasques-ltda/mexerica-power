import { describe, expect, test } from 'bun:test'

import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'
import { uiMessagesToTranscript } from '@/routes/agent/transcript'
import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import { refusedChannel, refusedChannelText } from './refused-channel'

describe('what a person reads when an automatic turn was refused another channel', () => {
  test('only a channel tool says it, and posting in its own words', () => {
    expect(refusedChannel('channel_post')).toBe('post')
    expect(refusedChannel('channel_read')).toBe('use')
    expect(refusedChannel('message_react')).toBe('use')
    for (const other of ['local_exec', 'save_memory', null])
      expect(refusedChannel(other)).toBeUndefined()
  })

  test('it is in every language, each its own', () => {
    for (const wanted of ['post', 'use'] as const) {
      const said = SUPPORTED_LANGUAGES.map((language) => refusedChannelText(wanted, language))

      expect(new Set(said).size).toBe(SUPPORTED_LANGUAGES.length)
    }
    expect(refusedChannelText('post', 'pt-BR')).toContain('Acesso total')
    expect(refusedChannelText('post')).toContain('Full Access')
  })

  test('the step keeps the mark live and when the conversation is opened again', () => {
    const log = createPreviewToolLog()
    const frames: Record<string, unknown>[] = []
    const call = { kind: 'tool' as const, toolCallId: 'call-1', title: 'nuphos-tools_nuphos_tool' }

    handlePreviewToolUpdate((frame) => frames.push(frame), log, {
      ...call,
      status: 'failed',
      contentText: 'refused',
      revealed: true,
      needsFullAccess: true,
    })
    // OpenCode repeats the refusal in its own words.
    handlePreviewToolUpdate((frame) => frames.push(frame), log, {
      ...call,
      status: 'failed',
      contentText: 'The user rejected permission',
    })
    expect(frames.find((frame) => frame.type === 'tool-output-error')).toMatchObject({
      errorText: 'refused',
      needsFullAccess: true,
    })
    expect(log.list()).toMatchObject([{ errorText: 'refused', needsFullAccess: true }])
    const part = {
      type: 'tool-channel_post',
      toolCallId: 'call-1',
      state: 'output-error',
      input: {},
      errorText: 'refused',
      needsFullAccess: true,
    }
    const [message] = uiMessagesToTranscript([
      { id: 'm', role: 'assistant', parts: [part] } as never,
    ])

    expect(message?.parts).toMatchObject([{ errorText: 'refused', needsFullAccess: true }])
  })
})
