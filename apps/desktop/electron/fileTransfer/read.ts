import { fetchStored } from './fetch-stored.ts'
import { readCappedBytes } from './read-capped.ts'

import type { TransferGroup } from './types'

export type FileBytesArgs = {
  channelId?: string
  teamId: string
  sessionId?: string
  groupId: string
  fileId: string
  maxBytes: number
}

// Injected so the read can be exercised without Electron (see read.test.ts).
export type ResolveGroup = (
  teamId: string,
  sessionId: string | undefined,
  groupId: string,
  channelId?: string,
) => Promise<TransferGroup>

/**
 * Read one file's bytes for an in-app preview, bounded by `maxBytes`.
 *
 * The body is streamed and the read stops the moment the count passes the cap,
 * so an oversized object is never pulled into memory. The record's own size is
 * not consulted — it may be null — the bytes decide. Null covers everything the
 * caller falls back to Download for: over the cap, expired, missing or empty.
 */
export async function readBoundedFile(
  args: FileBytesArgs,
  resolve: ResolveGroup,
): Promise<Uint8Array | null> {
  const group = await resolve(args.teamId, args.sessionId, args.groupId, args.channelId).catch(
    () => null,
  )

  if (!group) return null
  const file = group.files.find((f) => f.id === args.fileId)

  if (!file?.downloadUrl) return null
  const res = await fetchStored(args, { id: file.id, downloadUrl: file.downloadUrl }).catch(
    () => null,
  )

  if (!res?.ok || !res.body) return null
  const bytes = await readCappedBytes(res.body, args.maxBytes)

  // An empty object is nothing to preview.
  return bytes?.length ? bytes : null
}
