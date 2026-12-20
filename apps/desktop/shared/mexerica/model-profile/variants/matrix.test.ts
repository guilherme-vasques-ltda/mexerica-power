// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { lookupVariant } from './index.ts'

import type { Operation, VariantStatus } from './index.ts'

type Case = readonly [
  channel: string,
  model: string | null,
  operation: Operation,
  status?: VariantStatus,
]

const matrix: Record<string, readonly Case[]> = {
  openai: [
    ['responses', 'gpt-6.3-astra', 'chat'],
    ['responses', 'gpt-6.2-astra', 'describe'],
    ['responses', 'gpt-6.2-sol', 'chat'],
    ['responses', 'gpt-6.1-terra', 'chat'],
    ['chat-completions', 'gpt-6-astra', 'chat'],
    ['responses', 'gpt-6.1-sol', 'chat'],
    ['chat-completions', 'gpt-6-sol', 'chat'],
    ['responses', 'gpt-6-luna', 'chat'],
    ['responses', 'gpt-6.3-astra', 'document'],
    ['images', 'gpt-image-2.6-flare', 'generate'],
    ['images', 'gpt-image-2.6-sunburst', 'edit'],
    ['audio-transcriptions', 'gpt-transcribe', 'transcribe'],
    ['audio-transcriptions', 'whisper-1', 'transcribe', 'conditional'],
    ['live-webrtc', 'gpt-live-1.2', 'live'],
    ['live-websocket', 'gpt-live-1.1', 'live'],
    ['live-websocket', 'gpt-live-1', 'live', 'conditional'],
    ['audio-speech', 'gpt-4o-mini-tts', 'speak', 'conditional'],
    ['audio-speech', 'tts-1', 'speak', 'conditional'],
    ['audio-speech', 'tts-1-hd', 'speak', 'conditional'],
    ['decisions', 'gpt-6-luna', 'classify'],
    ['batch', 'gpt-6-luna', 'batch'],
  ],
  anthropic: [
    ['messages', 'claude-haiku-5-5', 'chat'],
    ['messages', 'claude-sonnet-5-5', 'tools'],
    ['messages', 'claude-opus-5-5', 'document'],
    ['messages', 'claude-fable-5-2', 'describe'],
    ['messages', 'claude-fable-5-1', 'chat'],
    ['messages', 'claude-fable-5', 'chat'],
    ['messages', 'claude-opus-5', 'chat'],
    ['messages', 'claude-sonnet-5', 'chat'],
    ['messages', 'claude-opus-4-8', 'chat'],
    ['messages', 'claude-opus-4-7', 'chat'],
    ['messages', 'claude-opus-4-6', 'chat'],
    ['messages', 'claude-sonnet-4-6', 'chat'],
    ['messages', 'claude-haiku-4-5-20251001', 'chat'],
    ['messages', 'claude-haiku-4-5', 'chat', 'conditional'],
    ['messages', 'claude-opus-4-5-20251101', 'chat', 'conditional'],
    ['messages', 'claude-opus-4-5', 'chat', 'conditional'],
    ['messages', 'claude-mythos-5-2', 'chat', 'conditional'],
    ['messages', 'claude-mythos-5-1', 'chat', 'conditional'],
    ['messages', 'claude-mythos-5', 'chat', 'conditional'],
    ['messages', 'claude-mythos-preview', 'chat', 'conditional'],
    ['batch', 'claude-haiku-5-5', 'batch'],
  ],
  google: [
    ['generate-content', 'gemini-helium', 'document'],
    ['generate-content', 'gemini-4-carbon', 'describe'],
    ['generate-content', 'gemini-4-neon', 'tools'],
    ['generate-content', 'gemini-4-hydrogen', 'chat'],
    ['generate-content', 'gemini-4-argon', 'chat', 'conditional'],
    ['generate-content', 'gemini-3.8-flash', 'chat'],
    ['generate-content', 'gemini-3.7-flash', 'chat', 'conditional'],
    ['generate-content', 'gemini-3.6-flash', 'chat'],
    ['generate-content', 'gemini-3.5-flash', 'chat', 'conditional'],
    ['generate-content', 'gemini-3.5-flash-lite', 'chat'],
    ['generate-content', 'gemini-3.1-flash-lite', 'chat'],
    ['generate-content', 'gemini-3.1-pro-preview', 'chat', 'conditional'],
    ['generate-content', 'gemini-3-flash-preview', 'chat', 'conditional'],
    ['generate-content', 'gemini-nano-banana-3', 'generate'],
    ['generate-content', 'gemini-nano-banana-2.1', 'edit'],
    ['generate-content', 'gemini-3.1-flash-image', 'generate'],
    ['generate-content', 'gemini-3.1-flash-lite-image', 'search', 'no'],
    ['generate-content', 'gemini-3-pro-image', 'edit'],
    ['generate-content', 'gemini-2.5-flash-image', 'edit', 'conditional'],
    ['interactions', 'gemini-omni-1.2-flash', 'extend'],
    ['interactions', 'gemini-omni-1.1-flash', 'generate', 'conditional'],
    ['generate-content', 'gemini-3.8-flash-tts', 'speak'],
    ['generate-content', 'gemini-3.8-flash-lite-tts', 'speak'],
    ['generate-content', 'gemini-3.5-transcribe', 'transcribe'],
    ['generate-content', 'gemini-transcribe-1', 'transcribe'],
    ['live', 'gemini-transcribe-live-1', 'transcribe'],
    ['live', 'gemini-4-live-translate', 'live', 'no'],
    ['live', 'gemini-live-1', 'live'],
    ['live', 'gemini-4-live', 'live'],
    ['live', 'gemini-3.8-live', 'live'],
    ['live-interactions', 'gemini-live-duplex-1', 'live', 'conditional'],
    ['decisions', 'gemini-decision-2', 'classify'],
    ['embeddings', 'gemini-embedding-2', 'embed'],
    ['batch', 'gemini-helium', 'batch'],
  ],
  meta: [
    ['responses', 'muse-wonder-1.0', 'chat', 'conditional'],
    ['responses', 'muse-spark-1.3', 'chat'],
    ['chat-completions', 'muse-spark-1.2', 'chat'],
    ['messages', 'muse-spark-1.1', 'chat'],
    ['responses', 'muse-ember-1.1', 'document'],
    ['responses', 'muse-ember-1.0', 'tools'],
    ['images', 'muse-image-2.0', 'edit'],
    ['responses', 'muse-image-1.0', 'generate'],
    ['videos', 'muse-video-2.0', 'extend'],
    ['audio-transcriptions', 'muse-voice-transcribe-1.0', 'transcribe'],
    ['live', 'muse-realtime-voice-1.0', 'live'],
    ['responses', 'sam-3.1', 'generate', 'no'],
    ['self-hosted', 'meta-models/Muse-Spark-Open-816B-A42B', 'chat', 'conditional'],
    ['self-hosted', 'meta-models/Muse-Glimmer-1.5-30B', 'describe', 'conditional'],
    ['self-hosted', 'meta-models/Muse-Glimmer-30B', 'chat', 'conditional'],
  ],
  xai: [
    ['responses', 'grok-4.7', 'chat'],
    ['chat-completions', 'grok-4.6', 'describe'],
    ['responses', 'grok-4.5', 'tools'],
    ['responses', 'grok-4.3', 'chat'],
    ['responses', 'grok-4.20-0309-reasoning', 'chat'],
    ['responses', 'grok-4.20', 'chat', 'conditional'],
    ['responses', 'grok-4.20-0309-non-reasoning', 'chat'],
    ['responses', 'grok-4.20-multi-agent-0309', 'chat', 'conditional'],
    ['images', 'grok-imagine-image', 'generate'],
    ['images', 'grok-imagine-image-2.0', 'edit'],
    ['videos', 'grok-imagine-video', 'extend'],
    ['videos', 'grok-imagine-video-1.5', 'generate'],
    ['videos', 'grok-imagine-video-1.5-lite', 'edit', 'no'],
    ['audio-transcriptions', 'grok-voice-transcribe-2.0', 'transcribe'],
    ['audio-speech', null, 'speak'],
    ['live', 'grok-voice-3.0', 'live'],
    ['live', 'grok-voice-latest', 'live', 'conditional'],
    ['live', 'grok-voice-2.0', 'live', 'conditional'],
    ['batch', 'grok-4.3', 'batch'],
    ['responses', 'grok-4-1-fast-reasoning', 'chat', 'conditional'],
    ['responses', 'grok-4-1-fast-non-reasoning', 'chat', 'conditional'],
    ['responses', 'grok-4-fast-reasoning', 'chat', 'conditional'],
    ['responses', 'grok-4-fast-non-reasoning', 'chat', 'conditional'],
    ['responses', 'grok-4-0709', 'chat', 'conditional'],
    ['responses', 'grok-3', 'chat', 'conditional'],
    ['responses', 'grok-build-0.1', 'chat', 'no'],
    ['images', 'grok-imagine-image-quality', 'generate', 'conditional'],
    ['images', 'grok-imagine-image-pro', 'edit', 'conditional'],
    ['audio-transcriptions', 'grok-voice-transcribe-1.0', 'transcribe', 'conditional'],
  ],
}

const sourceHosts: Record<string, string> = {
  openai: 'developers.openai.com',
  anthropic: 'platform.claude.com',
  google: 'aistudio.google.com',
  meta: 'dev.meta.ai',
  xai: 'docs.grok.com',
}

for (const [provider, cases] of Object.entries(matrix)) {
  for (const [channel, model, operation, status = 'yes'] of cases) {
    test(`${provider}/${channel}/${model ?? '(no model ID)'}: ${operation} is ${status}`, () => {
      const result = lookupVariant({ provider, channel, model, operation })

      assert.equal(result.status, status)
      assert.ok(result.source)
      assert.match(result.source, /^https:\/\//)
      assert.equal(new URL(result.source).hostname, sourceHosts[provider])
      assert.equal(result.reviewedAt, '2026-12-20')
    })
  }
}
