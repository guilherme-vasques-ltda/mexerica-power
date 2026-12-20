// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { lookupVariant } from './index.ts'

import type { Operation } from './index.ts'

const unknown = { status: 'unknown', source: null, reviewedAt: null }

test('does not infer capability or provenance for an unverified ID, provider, or channel', () => {
  const fixtures = [
    ['openai', 'responses', 'gpt-6.3-astra-future'],
    ['openai', 'responses', ' gpt-6.3-astra '],
    ['openai', 'responses', 'GPT-6.3-ASTRA'],
    ['openai', 'responses', 'openai/gpt-6.3-astra'],
    ['openai', 'codex', 'gpt-6.3-astra'],
    ['openai', 'chatgpt-login', 'gpt-6.3-astra'],
    ['azure', 'responses', 'gpt-6.3-astra'],
    ['bedrock', 'messages', 'claude-opus-5-5'],
    ['anthropic', 'vertex', 'claude-opus-5-5'],
    ['google', 'vertex', 'gemini-4-carbon'],
    ['concentrate', 'generate-content', 'gemini-4-carbon'],
    ['xai', 'grok-build', 'grok-4.7'],
    ['xai', 'responses', 'grok-4.7-fast'],
    ['meta', 'responses', 'muse-wonder-full'],
    ['meta', 'responses', 'muse-spark-open'],
    ['meta', 'responses', 'muse-glimmer-1.5'],
    ['meta', 'responses', 'muse-glimmer-1.0'],
    ['meta', 'responses', 'meta-models/unverified-checkpoint'],
    ['openrouter', 'responses', 'meta-models/Muse-Glimmer-1.5-30B'],
    ['xai', 'responses', 'grok-code-fast-1'],
    ['__proto__', 'responses', 'gpt-6.3-astra'],
  ]

  for (const [provider, channel, model] of fixtures) {
    assert.deepEqual(lookupVariant({ provider, channel, model, operation: 'chat' }), unknown)
  }
})

test('specialists do not become chat because they return text or accept conversation-shaped input', () => {
  const fixtures = [
    ['openai', 'responses', 'gpt-image-2.6-flare'],
    ['openai', 'responses', 'gpt-transcribe'],
    ['openai', 'decisions', 'gpt-6-luna'],
    ['google', 'generate-content', 'gemini-nano-banana-3'],
    ['google', 'generate-content', 'gemini-transcribe-1'],
    ['google', 'generate-content', 'gemini-3.8-flash-tts'],
    ['google', 'live', 'gemini-transcribe-live-1'],
    ['google', 'decisions', 'gemini-decision-2'],
    ['google', 'embeddings', 'gemini-embedding-2'],
    ['meta', 'responses', 'muse-image-1.0'],
    ['meta', 'responses', 'sam-3.1'],
    ['xai', 'images', 'grok-imagine-image-2.0'],
  ]

  for (const [provider, channel, model] of fixtures) {
    assert.equal(lookupVariant({ provider, channel, model, operation: 'chat' }).status, 'no')
  }
})

test('keeps documented restrictions separate from missing evidence', () => {
  const fixtures: [string, string, string | null, Operation, string][] = [
    ['google', 'generate-content', 'gemini-4-argon', 'chat', 'conditional'],
    ['google', 'generate-content', 'gemini-nano-banana-3', 'tools', 'no'],
    ['google', 'generate-content', 'gemini-nano-banana-2.1', 'search', 'conditional'],
    ['google', 'generate-content', 'gemini-3.1-flash-lite-image', 'search', 'no'],
    ['google', 'live', 'gemini-transcribe-live-1', 'live', 'no'],
    ['google', 'live', 'gemini-live-duplex-1', 'live', 'unknown'],
    ['meta', 'chat-completions', 'muse-spark-1.3', 'search', 'no'],
    ['meta', 'responses', 'muse-spark-1.3', 'search', 'conditional'],
    ['meta', 'chat-completions', 'muse-spark-1.3', 'document', 'yes'],
    ['meta', 'responses', 'muse-image-2.0', 'edit', 'no'],
    ['meta', 'responses', 'meta-models/Muse-Spark-Open-816B-A42B', 'chat', 'no'],
    ['meta', 'responses', 'meta-models/Muse-Glimmer-1.5-30B', 'chat', 'no'],
    ['meta', 'responses', 'meta-models/Muse-Glimmer-30B', 'chat', 'no'],
    ['meta', 'batch', 'muse-spark-1.3', 'batch', 'unknown'],
    ['xai', 'chat-completions', 'grok-4.7', 'search', 'no'],
    ['xai', 'videos', 'grok-imagine-video-1.5', 'extend', 'no'],
    ['xai', 'live', 'grok-voice-3.0', 'speak', 'no'],
    ['xai', 'audio-transcriptions', null, 'transcribe', 'unknown'],
    ['xai', 'audio-speech', 'grok-voice-3.0', 'speak', 'unknown'],
    ['xai', 'audio-speech', '', 'speak', 'unknown'],
    ['openai', 'responses', 'gpt-6.3-astra', 'tools', 'unknown'],
    ['openai', 'chat-completions', 'gpt-6.2-sol', 'tools', 'unknown'],
    ['openai', 'responses', 'gpt-6.3-astra', 'search', 'conditional'],
    ['openai', 'chat-completions', 'gpt-6.3-astra', 'search', 'no'],
    ['openai', 'chatgpt-login', 'gpt-image-2.6-flare', 'generate', 'no'],
    ['openai', 'chatgpt-login', 'gpt-6.2-sol', 'chat', 'conditional'],
    ['openai', 'chatgpt-login', 'gpt-6.1-sol', 'chat', 'conditional'],
    ['openai', 'live-websocket', 'gpt-live-1.2', 'describe', 'no'],
    ['openai', 'live-webrtc', 'gpt-live-1.2', 'describe', 'conditional'],
  ]

  for (const [provider, channel, model, operation, status] of fixtures) {
    assert.equal(
      lookupVariant({ provider, channel, model, operation }).status,
      status,
      `${provider}/${channel}/${model}: ${operation}`,
    )
  }
})
