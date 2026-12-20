import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { modelSupportsNativeAudio, saveNativeAudioRecording } from './nativeAudio'

import type { SessionConfigState } from '../../api/session-config-types'

function configWithModel(
  currentValue: string,
  options: Record<string, unknown>[],
): SessionConfigState {
  return {
    status: 'ready',
    options: [
      {
        id: 'model',
        name: 'Model',
        kind: 'model',
        currentValue,
        options: options as SessionConfigState['options'][number]['options'],
      },
    ],
  }
}

test('modelSupportsNativeAudio returns false when config is missing or has no capability metadata', () => {
  assert.equal(modelSupportsNativeAudio(null), false)
  assert.equal(modelSupportsNativeAudio(undefined), false)
  assert.equal(modelSupportsNativeAudio({ status: 'ready', options: [] }), false)
  // Must NEVER guess from model name alone.
  assert.equal(
    modelSupportsNativeAudio(
      configWithModel('gpt-4o-audio-preview', [
        { value: 'gpt-4o-audio-preview', name: 'GPT-4o Audio' },
      ]),
    ),
    false,
  )
  assert.equal(
    modelSupportsNativeAudio(
      configWithModel('gemini-2.5-pro', [{ value: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' }]),
    ),
    false,
  )
})

test('modelSupportsNativeAudio reads real metadata only from the selected model', () => {
  assert.equal(
    modelSupportsNativeAudio(
      configWithModel('m1', [
        { value: 'm1', name: 'Model 1', supportsAudio: true },
        { value: 'm2', name: 'Model 2', supportsAudio: false },
      ]),
    ),
    true,
  )
  assert.equal(
    modelSupportsNativeAudio(
      configWithModel('m2', [
        { value: 'm1', name: 'Model 1', supportsAudio: true },
        { value: 'm2', name: 'Model 2', supportsAudio: false },
      ]),
    ),
    false,
  )
  assert.equal(
    modelSupportsNativeAudio(
      configWithModel('m1', [{ value: 'm1', name: 'Model 1', inputModalities: ['text', 'audio'] }]),
    ),
    true,
  )
  assert.equal(
    modelSupportsNativeAudio(
      configWithModel('m1', [{ value: 'm1', name: 'Model 1', inputModalities: ['text', 'image'] }]),
    ),
    false,
  )
})

test('saveNativeAudioRecording returns saved path and falls back to null on failure or empty buffer', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4])
  const ok = await saveNativeAudioRecording(
    { filename: 'dictation.webm', bytes, contentType: 'audio/webm' },
    async (payload) => {
      assert.equal(payload.files[0]?.name, 'dictation.webm')
      assert.equal(payload.files[0]?.type, 'audio/webm')
      assert.equal(payload.files[0]?.bytes.byteLength, 4)

      return ['/attachments/dictation.webm']
    },
  )

  assert.equal(ok, '/attachments/dictation.webm')

  const failed = await saveNativeAudioRecording(
    { filename: 'dictation.webm', bytes, contentType: 'audio/webm' },
    async () => {
      throw new Error('disk full')
    },
  )

  assert.equal(failed, null)

  const empty = await saveNativeAudioRecording(
    { filename: 'dictation.webm', bytes: new Uint8Array(), contentType: 'audio/webm' },
    async () => ['/attachments/should-not-happen.webm'],
  )

  assert.equal(empty, null)
})
