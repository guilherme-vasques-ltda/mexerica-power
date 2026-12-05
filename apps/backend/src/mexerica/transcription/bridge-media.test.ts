import { describe, expect, test } from 'bun:test'

import {
  allowBridgeMedia,
  bridgeUploadsMedia,
  fileByteLimit,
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

function bridge(features: string[], bytes: unknown = 2048) {
  const calls: { method: string; params: unknown; timeoutMs?: number }[] = []

  return {
    calls,
    features: new Set(features),
    request: (method: string, params?: unknown, timeoutMs?: number) => {
      calls.push({ method, params, timeoutMs })

      return Promise.resolve(
        method === 'media.upload'
          ? { bytes }
          : { types: [], rev: (params as { rev?: number }).rev },
      )
    },
  }
}

describe('the bridge media calls', () => {
  test('a bridge that does not announce media upload is never asked for media', async () => {
    const old = bridge([])

    expect(bridgeUploadsMedia(old)).toBe(false)
    expect(await allowBridgeMedia(old, 'bot_1', 3, ['audio'], 4)).toBe(4)
    await expect(
      uploadThroughBridge(old, MEDIA, await providerUpload(), HOSTS),
    ).rejects.toMatchObject({
      code: 'transcription_bridge_outdated',
    })
    expect(old.calls).toEqual([])
  })

  test('the previous bridge, with media upload but no revisions, is never asked for media', async () => {
    const previous = bridge(['media.upload'])

    expect(bridgeUploadsMedia(previous)).toBe(false)
    expect(await allowBridgeMedia(previous, 'bot_1', 3, ['audio'], 4)).toBe(4)
    await expect(
      uploadThroughBridge(previous, MEDIA, await providerUpload(), HOSTS),
    ).rejects.toMatchObject({ code: 'transcription_bridge_outdated' })
    expect(previous.calls).toEqual([])
  })

  test('the file limit never passes what the bridge accepts', () => {
    expect(fileByteLimit({ maxFileBytes: 200 * 1024 * 1024 })).toBe(100 * 1024 * 1024)
    expect(fileByteLimit({ maxFileBytes: 1024 })).toBe(1024)
  })

  test('an answer without a plausible size is a failed upload, not a success', async () => {
    const upload = await providerUpload()

    for (const bytes of [null, 0, -1, 1.5, 'x', 100_001]) {
      await expect(
        uploadThroughBridge(
          bridge(['media.upload', 'media.revision'], bytes),
          MEDIA,
          upload,
          HOSTS,
        ),
      ).rejects.toMatchObject({ code: 'transcription_upload_failed' })
    }
  })

  test('the media list and the upload always carry the pairing attempt and the chat', async () => {
    const current = bridge(['media.upload', 'media.revision'])

    expect(await allowBridgeMedia(current, 'bot_1', 3, ['audio'], 4)).toBe(4)
    const bytes = await uploadThroughBridge(current, MEDIA, await providerUpload(), HOSTS)

    expect(bytes).toBe(2048)
    expect(current.calls[0]).toEqual({
      method: 'account.media',
      params: { account: 'bot_1', generation: 3, types: ['audio'], rev: 4 },
      timeoutMs: undefined,
    })
    expect(current.calls[1]).toMatchObject({
      method: 'media.upload',
      params: { generation: 3, chat: '5511@s.whatsapp.net', uploadUrl: SIGNED },
    })
    expect(current.calls[1]!.timeoutMs).toBeGreaterThan(5 * 60_000)
  })

  test('only an upload the provider answer created reaches the bridge, never a loose link', async () => {
    const current = bridge(['media.upload', 'media.revision'])
    const issued = await providerUpload()

    for (const loose of [
      { uploadUrl: SIGNED, uploadKey: 'in/abc' },
      { ...issued },
      Object.freeze({ uploadUrl: SIGNED, uploadKey: 'in/abc' }),
    ]) {
      await expect(uploadThroughBridge(current, MEDIA, loose, HOSTS)).rejects.toMatchObject({
        code: 'transcription_upload_refused',
      })
    }
    expect(() => {
      ;(issued as { uploadUrl: string }).uploadUrl = 'https://uploads.example.test/other'
    }).toThrow()
    expect(issued.uploadUrl).toBe(SIGNED)
    await expect(uploadThroughBridge(current, MEDIA, issued, [])).rejects.toMatchObject({
      code: 'transcription_upload_refused',
    })
    expect(current.calls).toEqual([])
  })
})
