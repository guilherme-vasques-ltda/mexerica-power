import { describe, expect, test } from 'bun:test'

import {
  allowBridgeMedia,
  BRIDGE_MEDIA,
  bridgeUploadsMedia,
  fileByteLimit,
  MEDIA_FILES_FEATURE,
  uploadThroughBridge,
} from './bridge-media'
import { requestUpload } from './mamute'

import type { SignedUpload } from './mamute'

const HOSTS = ['uploads.example.test']
const SIGNED =
  'https://uploads.example.test/in/abc?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE000000%2F20261205%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261205T000000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=' +
  'a'.repeat(64)
const MEDIA = {
  account: 'bot_1',
  generation: 3,
  chat: '5511@s.whatsapp.net',
  id: 'A1',
  maxBytes: 100_000,
}

/** An upload made the only way the code allows: from the provider's answer. */
function providerUpload(hosts: readonly string[] = HOSTS): Promise<SignedUpload> {
  return requestUpload('https://api.example.test', 'k', hosts, () =>
    Promise.resolve(
      new Response(JSON.stringify({ data: { uploadUrl: SIGNED, uploadKey: 'in/abc' } })),
    ),
  )
}

const CURRENT = ['media.revision', 'media.staged']
const YES = () => Promise.resolve(true)

function bridge(features: string[], bytes: unknown = 2048) {
  const calls: { method: string; params: unknown; timeoutMs?: number }[] = []

  return {
    calls,
    features: new Set(features),
    request: (method: string, params?: unknown, timeoutMs?: number) => {
      calls.push({ method, params, timeoutMs })

      if (method === 'media.fetch') return Promise.resolve({ token: 't1', bytes: 4 })
      if (method === 'media.put') return Promise.resolve({ bytes })
      if (method === 'media.drop') return Promise.resolve({})

      return Promise.resolve({ types: [], rev: (params as { rev?: number }).rev })
    },
  }
}

describe('the bridge media calls', () => {
  test('a bridge that does not announce media upload is never asked for media', async () => {
    const old = bridge([])

    expect(bridgeUploadsMedia(old)).toBe(false)
    expect(await allowBridgeMedia(old, 'bot_1', 3, ['audio'], 4)).toBe(4)
    await expect(
      uploadThroughBridge(old, MEDIA, await providerUpload(), HOSTS, YES),
    ).rejects.toMatchObject({
      code: 'transcription_bridge_outdated',
    })
    expect(old.calls).toEqual([])
  })

  test('the previous bridges, which PUT in one call, are never asked for media', async () => {
    for (const features of [['media.upload'], ['media.upload', 'media.revision']]) {
      const previous = bridge(features)

      expect(bridgeUploadsMedia(previous)).toBe(false)
      await expect(
        uploadThroughBridge(previous, MEDIA, await providerUpload(), HOSTS, YES),
      ).rejects.toMatchObject({ code: 'transcription_bridge_outdated' })
      expect(previous.calls).toEqual([])
    }
    expect(await allowBridgeMedia(bridge(['media.upload']), 'bot_1', 3, ['audio'], 4)).toBe(4)
  })

  test('photos and documents go only to a bridge that takes them; an older one gets the rest', async () => {
    const older = bridge(CURRENT)
    const newer = bridge([...CURRENT, MEDIA_FILES_FEATURE])

    expect(await allowBridgeMedia(older, 'bot_1', 3, BRIDGE_MEDIA, 4)).toBe(4)
    expect(await allowBridgeMedia(newer, 'bot_1', 3, BRIDGE_MEDIA, 4)).toBe(4)
    expect(older.calls[0]?.params).toMatchObject({ types: ['audio', 'video'] })
    expect(newer.calls[0]?.params).toMatchObject({
      types: ['audio', 'video', 'image', 'document'],
    })
  })

  test('the file limit never passes what the bridge accepts', () => {
    expect(fileByteLimit({ maxFileBytes: 200 * 1024 * 1024 })).toBe(100 * 1024 * 1024)
    expect(fileByteLimit({ maxFileBytes: 1024 })).toBe(1024)
  })

  test('an answer without a plausible size is a failed upload, not a success', async () => {
    const upload = await providerUpload()

    for (const bytes of [null, 0, -1, 1.5, 'x', 100_001]) {
      await expect(
        uploadThroughBridge(bridge(CURRENT, bytes), MEDIA, upload, HOSTS, YES),
      ).rejects.toMatchObject({ code: 'transcription_upload_failed' })
    }
  })

  test('the media list and the upload always carry the pairing attempt and the chat', async () => {
    const current = bridge(CURRENT)

    expect(await allowBridgeMedia(current, 'bot_1', 3, ['audio'], 4)).toBe(4)
    const bytes = await uploadThroughBridge(current, MEDIA, await providerUpload(), HOSTS, YES)

    expect(bytes).toBe(2048)
    expect(current.calls[0]).toEqual({
      method: 'account.media',
      params: { account: 'bot_1', generation: 3, types: ['audio'], rev: 4 },
      timeoutMs: undefined,
    })
    expect(current.calls[1]).toMatchObject({
      method: 'media.fetch',
      params: { account: 'bot_1', generation: 3, chat: '5511@s.whatsapp.net', id: 'A1' },
    })
    expect(current.calls[1]!.params).not.toHaveProperty('uploadUrl')
    expect(current.calls[1]!.timeoutMs).toBeGreaterThan(5 * 60_000)
    expect(current.calls[2]).toMatchObject({
      method: 'media.put',
      params: { account: 'bot_1', generation: 3, token: 't1', uploadUrl: SIGNED },
    })
    expect(current.calls).toHaveLength(3)
  })

  test('the media is checked again after the download; a no drops it and nothing is sent', async () => {
    for (const stillWanted of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('x')),
    ]) {
      const current = bridge(CURRENT)
      const sent = uploadThroughBridge(current, MEDIA, await providerUpload(), HOSTS, stillWanted)

      if ((await sent.catch(() => 'threw')) !== 'threw') expect(await sent).toBeNull()
      expect(current.calls.map((call) => call.method)).toEqual(['media.fetch', 'media.drop'])
      expect(current.calls[1]!.params).toEqual({ account: 'bot_1', generation: 3, token: 't1' })
    }
  })

  test('only an upload the provider answer created reaches the bridge, never a loose link', async () => {
    const current = bridge(CURRENT)
    const issued = await providerUpload()

    for (const loose of [
      { uploadUrl: SIGNED, uploadKey: 'in/abc' },
      { ...issued },
      Object.freeze({ uploadUrl: SIGNED, uploadKey: 'in/abc' }),
    ]) {
      await expect(uploadThroughBridge(current, MEDIA, loose, HOSTS, YES)).rejects.toMatchObject({
        code: 'transcription_upload_refused',
      })
    }
    expect(() => {
      ;(issued as { uploadUrl: string }).uploadUrl = 'https://uploads.example.test/other'
    }).toThrow()
    expect(issued.uploadUrl).toBe(SIGNED)
    await expect(uploadThroughBridge(current, MEDIA, issued, [], YES)).rejects.toMatchObject({
      code: 'transcription_upload_refused',
    })
    expect(current.calls).toEqual([])
  })
})
