import { describe, expect, test } from 'bun:test'

import { allowBridgeMedia, bridgeUploadsMedia, uploadThroughBridge } from './bridge-media'

const HOSTS = ['uploads.example.test']
const SIGNED = new URL(
  'https://uploads.example.test/in/abc?X-Amz-Algorithm=A&X-Amz-Credential=c&X-Amz-Date=d&X-Amz-Expires=1&X-Amz-SignedHeaders=host&X-Amz-Signature=s',
)

function bridge(features: string[], bytes: unknown = 2048) {
  const calls: { method: string; params: unknown; timeoutMs?: number }[] = []

  return {
    calls,
    features: new Set(features),
    request: (method: string, params?: unknown, timeoutMs?: number) => {
      calls.push({ method, params, timeoutMs })

      return Promise.resolve(method === 'media.upload' ? { bytes } : { types: [] })
    },
  }
}

describe('the bridge media calls', () => {
  test('a bridge that does not announce media upload is never asked for media', async () => {
    const old = bridge([])

    expect(bridgeUploadsMedia(old)).toBe(false)
    await allowBridgeMedia(old, 'bot_1', 3, ['audio'])
    await expect(
      uploadThroughBridge(
        old,
        {
          account: 'bot_1',
          generation: 3,
          chat: '5511@s.whatsapp.net',
          id: 'A1',
          uploadUrl: SIGNED,
          maxBytes: 100_000,
        },
        HOSTS,
      ),
    ).rejects.toMatchObject({ code: 'transcription_bridge_outdated' })
    expect(old.calls).toEqual([])
  })

  test('an answer without a plausible size is a failed upload, not a success', async () => {
    for (const bytes of [null, 0, -1, 1.5, 'x', 100_001]) {
      await expect(
        uploadThroughBridge(
          bridge(['media.upload'], bytes),
          {
            account: 'bot_1',
            generation: 3,
            chat: '5511@s.whatsapp.net',
            id: 'A1',
            uploadUrl: SIGNED,
            maxBytes: 100_000,
          },
          HOSTS,
        ),
      ).rejects.toMatchObject({ code: 'transcription_upload_failed' })
    }
  })

  test('the media list and the upload always carry the pairing attempt and the chat', async () => {
    const current = bridge(['media.upload'])

    await allowBridgeMedia(current, 'bot_1', 3, ['audio'])
    const bytes = await uploadThroughBridge(
      current,
      {
        account: 'bot_1',
        generation: 3,
        chat: '5511@s.whatsapp.net',
        id: 'A1',
        uploadUrl: SIGNED,
        maxBytes: 100_000,
      },
      HOSTS,
    )

    expect(bytes).toBe(2048)
    expect(current.calls[0]).toEqual({
      method: 'account.media',
      params: { account: 'bot_1', generation: 3, types: ['audio'] },
      timeoutMs: undefined,
    })
    expect(current.calls[1]).toMatchObject({
      method: 'media.upload',
      params: { generation: 3, chat: '5511@s.whatsapp.net', uploadUrl: SIGNED.toString() },
    })
    expect(current.calls[1]!.timeoutMs).toBeGreaterThan(5 * 60_000)
  })

  test('a link outside the operator hosts never reaches the bridge', async () => {
    const current = bridge(['media.upload'])
    const upload = {
      account: 'bot_1',
      generation: 3,
      chat: '5511@s.whatsapp.net',
      id: 'A1',
      maxBytes: 100,
    }

    for (const url of [
      'https://evil.test/in?sig=1',
      'https://uploads.example.test:8443/in?sig=1',
      'https://uploads.example.test/in',
      'https://uploads.example.test/in?anything=1',
    ]) {
      await expect(
        uploadThroughBridge(current, { ...upload, uploadUrl: new URL(url) }, HOSTS),
      ).rejects.toMatchObject({ code: 'transcription_upload_refused' })
    }
    await expect(
      uploadThroughBridge(current, { ...upload, uploadUrl: SIGNED }, []),
    ).rejects.toMatchObject({ code: 'transcription_upload_refused' })
    expect(current.calls).toEqual([])
  })
})
