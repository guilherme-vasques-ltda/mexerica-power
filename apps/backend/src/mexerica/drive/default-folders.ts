// The folders every Drive starts with (MEP-1805): made the first time a space is listed, a new one
// or one from before this, in the language of whoever pays for it. It happens once per space.
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'
import { logEvent } from '@/lib/observability'
import { resolveLanguage } from '@/mexerica/error-copy'
import { SIGNUP_DEFAULT } from '@/mexerica/language-adopt'

import { listFiles } from '../bot-storage/files'
import { storageSpaces } from '../bot-storage/store'

import names from '../../../../../packages/personal-areas/src/drive-folders.json'
import { documentFolders } from './folders'

import type { StorageSpace } from '../bot-storage/types'
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { Context } from 'hono'

export const DEFAULT_FOLDERS: Record<SupportedLanguage, string[]> = names

/**
 * Drives seeded before the names were recorded: the seed appended them together, in one language's
 * order. A rename keeps the position and a removal only closes the gap, so a folder of the person's
 * own that has one of these names, kept before or after, is out of step with them.
 */
export function seededFolders(folders: string[]): string[] {
  let best: string[] = []

  for (const names of Object.values(DEFAULT_FOLDERS))
    for (const start of folders.keys()) {
      const run: string[] = []
      let lead = -Infinity

      for (const [offset, name] of folders.slice(start).entries()) {
        const index = names.indexOf(name)

        if (index < 0 || index - offset < lead) continue
        lead = index - offset
        run.push(name)
      }
      if (run.length > best.length) best = run
    }

  return best
}

export function systemFolders(space: StorageSpace) {
  if (space.systemFolders) return space.systemFolders

  return space.defaultFoldersAt ? seededFolders(space.folders ?? []) : []
}

/** Recorded once: the folders the person makes later must not change the answer. */
async function recordSeeded(space: StorageSpace): Promise<StorageSpace> {
  if (space.systemFolders) return space
  const found = systemFolders(space)

  await storageSpaces().updateOne(
    { _id: space._id, systemFolders: { $exists: false } },
    { $set: { systemFolders: found } },
  )

  return { ...space, systemFolders: found }
}

const fold = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The language of the folders made for this person. */
export async function languageOf(userId: string, c: Pick<Context, 'req'>) {
  const user = ObjectId.isValid(userId)
    ? await users().findOne({ _id: new ObjectId(userId) }, { projection: { language: 1 } })
    : null

  return resolveLanguage({
    // The signup default says the person never picked one; the app's own locale does.
    accountLanguage: user?.language === SIGNUP_DEFAULT ? null : user?.language,
    atlasLocale: c.req.header('X-Atlas-Locale'),
    acceptLanguage: c.req.header('Accept-Language'),
  })
}

/** A Bot already has its fixed folders. A failure here never keeps the person from their files. */
export async function seedDefaultFolders(
  space: StorageSpace,
  c: Pick<Context, 'req'>,
): Promise<StorageSpace> {
  if (space.kind === 'bot' || space.kind === 'document') return space
  try {
    if (space.defaultFoldersAt) return await recordSeeded(space)
    const [language, listed, inDocuments] = await Promise.all([
      languageOf(space.payerUserId, c),
      listFiles(space, ''),
      documentFolders(space),
    ])
    const taken = new Set([...listed.folders, ...inDocuments].map(fold))
    const missing = DEFAULT_FOLDERS[language].filter((name) => !taken.has(fold(name)))

    // The mark and the folders are one write: of two first visits, only one makes them.
    await storageSpaces().updateOne(
      { _id: space._id, defaultFoldersAt: { $exists: false } },
      {
        $set: { defaultFoldersAt: new Date(), systemFolders: missing },
        $addToSet: { folders: { $each: missing } },
      },
    )

    return (await storageSpaces().findOne({ _id: space._id })) ?? space
  } catch (error) {
    logEvent('warn', 'drive.default_folders_failed', {
      message: error instanceof Error ? error.message : String(error),
    })

    return space
  }
}
