// Saves a file a Captain delivered to the person's own Drive.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { ensureSpace } from '../bot-storage/files'
import { fileName, sharedFolder } from '../bot-storage/names'
import { storageFiles, storageSpaces } from '../bot-storage/store'
import { actorFor } from '../drive/access'
import { documentsIn, folderSubtree } from '../drive/folders'
import { documents } from '../drive/storage'

import { AgentApiError, readCapy } from './agent-clients'
import { keptCopy } from './personal-capy-copy'
import { DOWNLOAD_LIMITS, openDownload } from './personal-capy-download'
import {
  fileChanged,
  fileTooLarge,
  fileUnavailable,
  folderGone,
  incompleteDownload,
  messageFiles,
  placeOffline,
  shownFile,
} from './personal-capy-files'
import { findCapyMessage, requireCapyTarget } from './personal-capy-target'
import { capyView } from './personal-capy-view'
import { hash, unavailable } from './store'

import type { BotStorageContext } from '../bot-storage/files'
import type { StorageSpace } from '../bot-storage/types'
import type { operation } from './operations'
import type { DownloadLimits } from './personal-capy-download'
import type { CapyFile } from './personal-capy-files'
import type { Scope } from './store'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { pinnedFetch } from '@/lib/net/safe-outbound'

export type CapySaveOp = Extract<z.infer<typeof operation>, { kind: 'capy-save-file' }>

export type CapyFilesDeps = {
  settings: () => MexericaBotStorageSettings
  context: (settings: MexericaBotStorageSettings) => BotStorageContext
  /** The download host and its patience; tests stand in for both. */
  fetch?: typeof pinnedFetch
  limits?: DownloadLimits
}

/** Files are offered only where each person has a Drive of their own. */
export function capyFilesOn({ settings }: CapyFilesDeps) {
  const { enabled, shared } = settings()

  return enabled && shared
}

type Authority = () => Promise<{ revision: string; open: () => string } | null>

/** A Drive name from the Captain's: one segment, short enough to take a " (2)". */
export function driveName(name: string): string {
  const clean = name
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/gu, '_')
    .trim()
  const dot = clean.lastIndexOf('.')
  const ext = dot > 0 && clean.length - dot <= 16 ? clean.slice(dot) : ''
  let stem = Array.from(clean.slice(0, clean.length - ext.length))

  while (stem.length && Buffer.byteLength(stem.join('') + ext) > 240) stem = stem.slice(0, -1)

  let kept = stem.join('') + ext

  while (kept.endsWith('.') || kept.endsWith(' ')) kept = kept.slice(0, -1)

  return fileName(kept) ?? 'file'
}

/** Why the origin cannot be read is never told apart: revoked and gone look the same. */
const origin = (error: unknown): never => {
  const lost =
    (error instanceof AppError && error.code === 'agent_unauthorized') ||
    (error instanceof AgentApiError && (error.kind === 'unauthorized' || error.status === 404))

  if (lost) throw fileUnavailable()
  if (error instanceof AgentApiError) throw incompleteDownload()
  throw error
}

export async function saveCapyFile(
  scope: Scope,
  op: CapySaveOp,
  authorize: Authority,
  files: CapyFilesDeps,
  get = readCapy,
) {
  if (!capyFilesOn(files)) throw unavailable()
  const account = await authorize()

  if (!account || account.revision !== op.revision) throw fileUnavailable()
  const folder = sharedFolder(op.folder)

  if (folder === null) throw folderGone()
  const key = account.open()
  const view = capyView(key, get)
  const path = `/threads/${view.opaque(op.captain)}` as const

  /** Session, membership, connection, Captain and message, all as they are now. */
  const readOrigin = async () => {
    try {
      const captain = await requireCapyTarget(op, key, get, view)
      const message = await findCapyMessage(path, op, op.message, key, get, view)
      const file = message && messageFiles(message, view).find((item) => item.id === op.file)

      if ((await authorize())?.revision !== account.revision || !file) throw fileUnavailable()

      return { captain, file }
    } catch (error) {
      return origin(error)
    }
  }
  const delivery = ({ id, name, size, contentSha, version }: CapyFile) =>
    hash(JSON.stringify([op.captain, op.message, id, name, size, contentSha, version]))
  const { captain, file } = await readOrigin()

  if (
    file.name !== op.expected.name ||
    file.size !== op.expected.size ||
    file.version !== op.expected.version ||
    file.mark !== op.expected.mark
  )
    throw fileChanged(shownFile(file))
  const settings = files.settings()
  const ctx = openStorage(files, settings)

  if (file.size > ctx.maxFileBytes) throw fileTooLarge()
  const space = await ownDrive(scope, folder)
  const kept = delivery(file)

  const { file: saved, existing } = await keptCopy(
    ctx,
    space,
    {
      folder,
      name: driveName(file.name),
      size: file.size,
      contentType: file.type,
      origin: {
        kind: 'capy',
        captainId: op.captain,
        captainName: view.display(captain.name, 80),
        messageId: op.message,
        fileId: file.id,
        ...(file.version ? { version: file.version } : {}),
        delivery: kept,
      },
      createdBy: { userId: scope.userId },
    },
    async () => {
      const link = await get(`${path}/attachments/${view.opaque(file.id)}/download`, key)
        .then((raw) => z.object({ url: z.string().max(8192) }).parse(raw))
        .catch(origin)

      return openDownload(link.url, files.fetch, files.limits ?? DOWNLOAD_LIMITS).catch(() => {
        throw incompleteDownload()
      })
    },
    async (pendingId) => {
      if (delivery((await readOrigin()).file) !== kept) throw fileUnavailable()
      // A folder deleted meanwhile must not come back; a renamed one took the pending file along.
      const pending = await storageFiles().findOne({ _id: pendingId })

      if (pending) await requireFolder(space, pending.folder)
    },
  )

  // A second request may have waited for another one's copy: it is told only if it still may.
  if (existing && (await authorize())?.revision !== account.revision) throw fileUnavailable()

  return { file: { id: saved._id, name: saved.name, folder: saved.folder }, existing }
}

/** A disk that is not there already fails here, before anything is written. */
function openStorage({ context }: CapyFilesDeps, settings: MexericaBotStorageSettings) {
  try {
    return context(settings)
  } catch {
    throw placeOffline()
  }
}

/** The person's own Drive, and only that one, with the folder still in it. */
async function ownDrive({ teamId, userId }: Scope, folder: string): Promise<StorageSpace> {
  const actor = await actorFor(teamId, userId)
  const space = await ensureSpace({
    teamId: actor.teamId,
    kind: 'personal',
    ref: actor.userId,
    payerUserId: actor.userId,
  })

  await requireFolder(space, folder)

  return space
}

/** A folder is there while the person made it or something kept is in it. */
async function requireFolder(space: StorageSpace, folder: string) {
  if (!folder) return
  const inside = folderSubtree(folder)
  const found = await Promise.all([
    storageSpaces().findOne({ _id: space._id, folders: inside }, { projection: { _id: 1 } }),
    storageFiles().findOne(
      {
        spaceId: space._id,
        folder: inside,
        state: { $in: ['ready', 'unavailable'] },
        trashedAt: { $exists: false },
      },
      { projection: { _id: 1 } },
    ),
    documents().findOne(documentsIn(space, folder), { projection: { _id: 1 } }),
  ])

  if (!found.some(Boolean)) throw folderGone()
}
