import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'

import {
  PageTooLargeError,
  assemblePage,
} from '../../../../../packages/page-export/src/assemble.ts'
import { BotStorageError, providerFor } from '../bot-storage/files'
import { storageFiles } from '../bot-storage/store'

import { MAX_PAGE_BYTES, cdnFiles } from './cdn-files'

import type { BotStorageContext } from '../bot-storage/files'
import type { Prototype } from '../prototypes/store'
import type { AssembledPage, FetchAsset } from '../../../../../packages/page-export/src/assemble.ts'

/** The app words these; anything else in `missing` is the address of a file that did not load. */
const TEXTS = {
  liveData: 'live_data',
  remoteModule: 'module_imports',
  importsMore: (url: string) => `module_imports:${url}`,
}

/** The version's page as the Bot wrote it; one in the trash or deleted is not found. */
async function keptPage(ctx: BotStorageContext, line: Prototype, version: number) {
  const kept = line.versions.find((item) => item.version === version)
  const file =
    kept &&
    (await storageFiles().findOne({
      _id: kept.fileId,
      teamId: line.teamId,
      state: 'ready',
      trashedAt: { $exists: false },
    }))

  if (!file) throw new AppError(404, 'not_found', 'Page not found')
  const stored = await (await providerFor(ctx, file.location)).read(file.objectKey)
  const bytes = stored && (await new Response(stored.body).bytes())

  if (!bytes || createHash('sha256').update(bytes).digest('hex') !== kept.sha256)
    throw new BotStorageError(409, 'storage_file_unavailable', 'This file is not available')

  return { kind: 'html' as const, title: kept.title, content: new TextDecoder().decode(bytes) }
}

/** The version as one file, what may not work in it, or null when it is too large to publish. */
export async function assembleVersion(
  ctx: BotStorageContext,
  line: Prototype,
  version: number,
  files: FetchAsset = cdnFiles(),
): Promise<AssembledPage | null> {
  const page = await keptPage(ctx, line, version)

  try {
    const file = await assemblePage(page, files, TEXTS, MAX_PAGE_BYTES)

    return Buffer.byteLength(file.content) > MAX_PAGE_BYTES ? null : file
  } catch (error) {
    if (error instanceof PageTooLargeError) return null
    throw error
  }
}

/** The file to publish, no worse than what the person confirmed. */
export async function confirmedVersion(
  ctx: BotStorageContext,
  line: Prototype,
  { version, missing }: { version: number; missing?: string[] },
  files?: FetchAsset,
): Promise<string> {
  const file = await assembleVersion(ctx, line, version, files)

  if (!file) throw new AppError(413, 'pages_size', 'This page is too large to publish')
  if (missing && file.missing.some((item) => !missing.includes(item)))
    throw new AppError(409, 'pages_conflict', 'This page changed. Check it and try again.')

  return file.content
}
