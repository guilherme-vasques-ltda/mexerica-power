// A drawn PNG goes to the conversation, which keeps it for a day, and to the Agent's files.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { createTransfer, finalizeTransfer } from '@/lib/file-transfer/service'
import { botImageFiles } from '@/mexerica/images/files'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

/**
 * How a reply cites a file the server keeps. Not an address anyone fetches: every app recognizes
 * it and asks its own server for the file, so it holds on a self-hosted one too.
 */
export const REPLY_IMAGE_PREFIX = 'https://mexerica.app/_reply-images/'

export type Kept = 'saved' | 'off' | 'no_space' | 'failed'

const PUT_TIMEOUT_MS = 60_000

/** The transfer group holding the PNG, under the label the apps draw inline. */
export async function shareScreen(
  ctx: PreviewToolContext,
  fileName: string,
  png: Buffer,
): Promise<string> {
  const scope = {
    teamId: new ObjectId(ctx.teamId),
    userId: ctx.userId,
    sessionId: ctx.sessionId,
  }
  const created = await createTransfer(
    scope,
    'download',
    [{ fileName, size: png.length, contentType: 'image/png' }],
    'Reply image',
  )
  const put = await fetch(created.files[0]!.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'image/png' },
    body: Uint8Array.from(png),
    signal: AbortSignal.timeout(PUT_TIMEOUT_MS),
  })

  if (!put.ok) throw new Error(`upload failed: HTTP ${String(put.status)}`)
  const finalized = await finalizeTransfer(scope, created.groupId)

  if (finalized.status !== 'ready') throw new Error('upload incomplete')

  return created.groupId
}

export async function keepScreen(bot: StorageBot, name: string, png: Buffer): Promise<Kept> {
  if (!config.mexericaBotStorage.enabled) return 'off'
  try {
    const saved = await botImageFiles().save(bot, { name, type: 'image/png', bytes: png }, () =>
      Promise.resolve(true),
    )

    if (saved === 'no_space') return 'no_space'

    return saved ? 'saved' : 'failed'
  } catch {
    return 'failed'
  }
}
