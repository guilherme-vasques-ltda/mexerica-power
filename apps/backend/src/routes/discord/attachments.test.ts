// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, spyOn, test } from 'bun:test'

import * as inboundFiles from '@/lib/agent/inbound-files'
import * as discord from '@/lib/discord/api'
import { useFileTransferService } from '@/lib/test/doubles/file-transfer-service'

import { ingestDiscordAttachments, postAgentProducedDiscordFiles } from './attachments'
import { discordMessageText } from './message'

const scope = { teamId: '0123456789abcdef01234567', userId: 'user-1', sessionId: 'session-1' }

useFileTransferService({
  listSessionDownloadsSince: () =>
    Promise.resolve([
      {
        files: [
          {
            status: 'ready',
            downloadUrl: 'https://storage.test/download',
            fileName: 'sample.bin',
            size: 3,
          },
        ],
      },
    ]),
})

test('posts the exact bytes for a Discord attachment', async () => {
  const bytes = Buffer.from([0, 1, 2, 3, 0]).subarray(1, 4)

  using download = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
  using read = spyOn(inboundFiles, 'readBoundedBody').mockResolvedValue(bytes)
  using post = spyOn(discord, 'discordApi').mockResolvedValue(undefined)

  await postAgentProducedDiscordFiles({
    ...scope,
    channelId: 'example',
    since: new Date(0),
    isConnected: () => Promise.resolve(true),
  })

  expect(download).toHaveBeenCalledTimes(1)
  expect(read).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledTimes(1)
  const [, request] = post.mock.calls[0]!

  expect(request?.method).toBe('POST')
  if (!(request?.body instanceof FormData)) throw new Error('Expected multipart upload')
  const file = request.body.get('files[0]')

  if (!(file instanceof File)) throw new Error('Expected multipart file')
  expect(file.name).toBe('sample.bin')
  expect(file.size).toBe(3)
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
})

describe('Discord attachments', () => {
  test('adds nothing to a message without attachments', async () => {
    expect(await ingestDiscordAttachments({ ...scope, attachments: undefined })).toBe('')
    expect(await ingestDiscordAttachments({ ...scope, attachments: [] })).toBe('')
  })

  test('does not fetch a link outside the Discord CDN and says the file was unreadable', async () => {
    expect(
      await ingestDiscordAttachments({
        ...scope,
        attachments: [{ filename: 'notes.txt', url: 'http://169.254.169.254/latest/meta-data' }],
      }),
    ).toBe(inboundFiles.INBOUND_FILE_FAILURE_NOTE)
  })

  test('rejects non-HTTPS Discord CDN attachment URLs', async () => {
    const download = spyOn(globalThis, 'fetch')

    try {
      expect(
        await ingestDiscordAttachments({
          ...scope,
          attachments: [
            { filename: 'notes.txt', url: 'http://cdn.discordapp.com/attachments/1/2/notes.txt' },
          ],
        }),
      ).toBe(inboundFiles.INBOUND_FILE_FAILURE_NOTE)
      expect(download).not.toHaveBeenCalled()
    } finally {
      download.mockRestore()
    }
  })
})

describe('Discord message text', () => {
  const event = (content: string, attachments = 0) => ({
    id: '1',
    channel_id: '2',
    content,
    attachments: Array.from({ length: attachments }, () => ({ filename: 'a.png', url: 'x' })),
  })

  test('strips the mention and keeps what was said', () => {
    expect(discordMessageText(event('<@42> what is this'), '42', false)).toBe('what is this')
  })

  test('lets a file stand in for a wordless message', () => {
    expect(discordMessageText(event('<@42>', 1), '42', false)).toBe('See the attached file(s).')
    expect(discordMessageText(event('<@42>'), '42', true)).toBe(
      'Please join the conversation using the thread context.',
    )
    expect(discordMessageText(event('<@42>'), '42', false)).toBe('')
  })
})
