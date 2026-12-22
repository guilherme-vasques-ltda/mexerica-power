// The bot's files (MEP-180), as the server announces and answers them. An app shows nothing of it
// unless /agent/mexerica-storage/capabilities says botStorage: an old server answers 404 or {}.
import { parseWhatsappOrigin, removalIds } from './whatsapp-media.ts'

export type StorageCapabilities = {
  botStorage: boolean
  shared: boolean
  quota: boolean
  /** Moving the person's files to where new ones go (S6), copies of a Bot (S10), a computer (S11). */
  move?: true
  backup?: true
  device?: true
  /** Deleting one's own archived Bot for good, with its files (MEP-1606). */
  botDeletion?: true
}

export const NO_STORAGE: StorageCapabilities = { botStorage: false, shared: false, quota: false }

export const BOT_FOLDERS = [
  'midias',
  'artifacts',
  'recebidos',
  'gerados',
  'whatsapp',
  'conversas',
  'backups',
  'exportacoes',
] as const

export type BotFolder = (typeof BOT_FOLDERS)[number]
export type StoredFile = {
  id: string
  folder: string
  name: string
  size: number
  contentType: string
  state: 'ready' | 'pending' | 'unavailable'
  origin: string
  createdAt: string
  updatedAt: string
  trashedAt?: string
  purgeAfter?: string
  /** A received WhatsApp media: its message, its inbox contact and when it arrived. */
  whatsapp?: ReturnType<typeof parseWhatsappOrigin>
}

export type FileListing = { files: StoredFile[]; folders: string[]; canWrite: boolean }
export type UsageCount = { bytes: number; files: number }
export type SpaceUsage = { bytes: number; folders: Record<string, UsageCount>; trash: UsageCount }

export type DeletionRequest = {
  id: string
  fileIds: string[]
  bytes: number
  reason: string
  createdAt: string
  expiresAt: string
  /** The person already said yes and the deletion stopped half way: it can only be resumed. */
  confirmed: boolean
}

export type StorageQuota = { bytes: number; limitBytes: number | null; freeBytes: number | null }

/** One thing the Desktop asks of a bot's space; the main process turns it into a request. */
export type BotStorageOp =
  | { kind: 'list'; folder: string }
  | { kind: 'trashList' }
  | { kind: 'usage' }
  | { kind: 'deletions' }
  | { kind: 'move'; fileId: string; folder?: string; name?: string }
  | { kind: 'trash'; fileId: string }
  | { kind: 'restore'; fileId: string }
  | { kind: 'delete'; fileId: string }
  | { kind: 'confirmDeletion'; requestId: string }
  | { kind: 'dismissDeletion'; requestId: string }
  | { kind: 'removeWhatsappMedia'; fileIds: string[] }

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** Each key counts only when exactly true, so a server without the storage shows nothing. */
export function parseStorageCapabilities(raw: unknown): StorageCapabilities {
  if (!isObject(raw) || raw.botStorage !== true) return NO_STORAGE

  return {
    botStorage: true,
    shared: raw.botStorageShared === true,
    quota: raw.botStorageQuota === true,
    ...(raw.botStorageMove === true ? { move: true } : {}),
    ...(raw.botStorageBackup === true ? { backup: true } : {}),
    ...(raw.botStorageDevice === true ? { device: true } : {}),
    ...(raw.botDeletion === true ? { botDeletion: true } : {}),
  }
}

export function parseFile(raw: unknown): StoredFile | null {
  if (!isObject(raw)) return null
  const { id, folder, name, size, contentType, state, origin, createdAt, updatedAt } = raw

  if (!isText(id) || !isText(folder) || !isText(name) || !isCount(size)) return null
  if (!isText(createdAt) || !isText(updatedAt)) return null

  return {
    id,
    folder,
    name,
    size,
    contentType: isText(contentType) ? contentType : 'application/octet-stream',
    state: state === 'ready' || state === 'pending' ? state : 'unavailable',
    origin: isText(origin) ? origin : 'upload',
    createdAt,
    updatedAt,
    ...(isText(raw.trashedAt) ? { trashedAt: raw.trashedAt } : {}),
    ...(isText(raw.purgeAfter) ? { purgeAfter: raw.purgeAfter } : {}),
    ...(isObject(raw.whatsapp) ? { whatsapp: parseWhatsappOrigin(raw.whatsapp) } : {}),
  }
}

export function parseFileListing(raw: unknown): FileListing {
  if (!isObject(raw)) return { files: [], folders: [], canWrite: false }
  const files = Array.isArray(raw.files) ? raw.files.map(parseFile).filter((f) => f !== null) : []
  const folders = Array.isArray(raw.folders) ? raw.folders.filter(isText) : []

  return { files, folders, canWrite: raw.canWrite === true }
}

function parseCount(raw: unknown): UsageCount {
  return isObject(raw) && isCount(raw.bytes) && isCount(raw.files)
    ? { bytes: raw.bytes, files: raw.files }
    : { bytes: 0, files: 0 }
}

export function parseSpaceUsage(raw: unknown): SpaceUsage {
  if (!isObject(raw)) return { bytes: 0, folders: {}, trash: { bytes: 0, files: 0 } }
  const folders: Record<string, UsageCount> = {}

  if (isObject(raw.folders))
    for (const [name, count] of Object.entries(raw.folders)) folders[name] = parseCount(count)

  return { bytes: isCount(raw.bytes) ? raw.bytes : 0, folders, trash: parseCount(raw.trash) }
}

export function parseDeletions(raw: unknown): DeletionRequest[] {
  if (!isObject(raw) || !Array.isArray(raw.deletions)) return []

  return raw.deletions.flatMap((item: unknown) => {
    if (!isObject(item)) return []
    const { id, fileIds, bytes, reason, createdAt, expiresAt } = item

    if (!isText(id) || !Array.isArray(fileIds) || !isCount(bytes)) return []
    if (!isText(createdAt) || !isText(expiresAt)) return []

    return [
      {
        id,
        fileIds: fileIds.filter(isText),
        bytes,
        reason: isText(reason) ? reason : '',
        createdAt,
        expiresAt,
        confirmed: item.confirmed === true,
      },
    ]
  })
}

const freeOf = (free: unknown, left: number) => (isCount(free) ? free : Math.max(0, left))

export function parseQuota(raw: unknown): StorageQuota | null {
  if (!isObject(raw) || !isCount(raw.bytes)) return null
  const limitBytes = isCount(raw.limitBytes) ? raw.limitBytes : null

  return {
    bytes: raw.bytes,
    limitBytes,
    freeBytes: limitBytes === null ? null : freeOf(raw.freeBytes, limitBytes - raw.bytes),
  }
}

const ID = /^[\w-]{1,128}$/u

/** Ids go into a path, so anything but a plain id is refused before a request is made. */
export function safeId(value: unknown): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error('Invalid id')

  return value
}

/** Where a bot's space (or another area of the bot) lives, with its team as a query. */
export function botStoragePath(
  sessionId: string,
  rest: string,
  query: Record<string, string | undefined> = {},
  area = 'mexerica-storage',
): string {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, value)
  const search = params.toString()
  const base = `/agent/bots/${encodeURIComponent(safeId(sessionId))}/${area}/${rest}`

  return search ? `${base}?${search}` : base
}

/** The method, path and body of one operation on a bot's space. */
export function botStorageRequest(
  sessionId: string,
  teamId: string | undefined,
  op: BotStorageOp,
): { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: Json } {
  const at = (rest: string, query: Record<string, string | undefined> = {}) =>
    botStoragePath(sessionId, rest, { ...query, teamId })
  const file = (id: string) => `files/${encodeURIComponent(safeId(id))}`
  const deletion = (id: string) => `deletions/${encodeURIComponent(safeId(id))}`

  switch (op.kind) {
    case 'list':
      return { method: 'GET', path: at('files', { folder: op.folder }) }
    case 'trashList':
      return { method: 'GET', path: at('files', { trash: 'true' }) }
    case 'usage':
      return { method: 'GET', path: at('usage') }
    case 'deletions':
      return { method: 'GET', path: at('deletions') }
    case 'move':
      return {
        method: 'PATCH',
        path: at(file(op.fileId)),
        body: {
          ...(op.folder !== undefined ? { folder: op.folder } : {}),
          ...(op.name !== undefined ? { name: op.name } : {}),
        },
      }
    case 'trash':
      return { method: 'POST', path: at(`${file(op.fileId)}/trash`) }
    case 'restore':
      return { method: 'POST', path: at(`${file(op.fileId)}/restore`) }
    case 'delete':
      return { method: 'DELETE', path: at(file(op.fileId)) }
    case 'confirmDeletion':
      return { method: 'POST', path: at(`${deletion(op.requestId)}/confirm`) }
    case 'dismissDeletion':
      return { method: 'POST', path: at(`${deletion(op.requestId)}/dismiss`) }
    case 'removeWhatsappMedia':
      return {
        method: 'POST',
        path: botStoragePath(sessionId, 'media/remove', { teamId }, 'whatsapp'),
        body: { fileIds: removalIds(op.fileIds).map(safeId) },
      }
  }
}

/** The download link the server signs for one file. */
export function downloadPath(sessionId: string, teamId: string | undefined, fileId: string) {
  return botStoragePath(sessionId, `files/${encodeURIComponent(safeId(fileId))}/download`, {
    teamId,
  })
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const

/** Sizes the way a person reads them, in powers of 1000 like the quota: 380 MB, 1 GB. */
export function formatSize(bytes: number, language = 'en'): string {
  let value = Math.max(0, bytes)
  let unit = 0

  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000
    unit++
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(value)

  return `${number} ${UNITS[unit]}`
}

export type UsageLevel = 'ok' | 'near' | 'full'

/** How full the quota is: near from 90%, full when nothing is left; a zero limit is full. */
export function usageMeter(
  quota: StorageQuota | null,
): { percent: number; level: UsageLevel } | null {
  if (!quota || quota.limitBytes === null) return null
  if (quota.limitBytes === 0) return { percent: 100, level: 'full' }
  const percent = Math.min(100, Math.round((quota.bytes / quota.limitBytes) * 100))
  const level: UsageLevel = (quota.freeBytes ?? 0) <= 0 ? 'full' : percent >= 90 ? 'near' : 'ok'

  return { percent, level }
}

/** The files a deletion request names that are known here; the rest are counted apart. */
export function filesOfRequest(request: DeletionRequest, known: StoredFile[]) {
  const byId = new Map(known.map((file) => [file.id, file]))
  const found = request.fileIds.flatMap((id) => byId.get(id) ?? [])

  return { found, unknown: request.fileIds.length - found.length }
}
