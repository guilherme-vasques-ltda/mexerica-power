import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, mkdir, open, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { VIDEO_LIMITS } from '../../../shared/mexerica/video-attachments.ts'

import { videoError } from './decode.ts'

import type { VideoMime } from '../../../shared/mexerica/video-attachments.ts'

export type VideoScope = { hub: string; account: string; team: string; conversation: string }
type Cipher = { seal: (value: string) => Buffer; open: (sealed: Buffer) => string }
type Check = () => void
type LocalVideo = { name: string; mime: VideoMime; durationMs: number; bytes: Buffer }

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const base64Limit = Math.ceil(VIDEO_LIMITS.bytes / 3) * 4
const sealedLimit = base64Limit * 2 + 8192
const hash = (scope: readonly string[]) =>
  createHash('sha256').update(JSON.stringify(scope)).digest('hex')

function room(root: string, { hub, account, team, conversation }: VideoScope) {
  if (!hub || !account || !team || !conversation) throw videoError('unavailable')

  return join(root, hash([hub, account, team, conversation]))
}

async function readSealed(target: string, check: Check) {
  const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw videoError('unavailable')
    },
  )

  if (!file) return null
  try {
    const stat = await file.stat()

    check()
    if (!stat.isFile() || stat.size <= 0 || stat.size > sealedLimit) throw videoError('unavailable')
    const sealed = Buffer.alloc(stat.size)
    const { bytesRead } = await file.read(sealed, 0, sealed.length, 0)

    if (bytesRead !== sealed.length) throw videoError('unavailable')
    check()

    return sealed
  } finally {
    await file.close()
  }
}

function localVideo(value: unknown, id: string, scope: string): LocalVideo {
  const row = value as {
    id?: unknown
    scope?: unknown
    name?: unknown
    mime?: unknown
    durationMs?: unknown
    data?: unknown
  } | null

  if (
    row?.id !== id ||
    row.scope !== scope ||
    typeof row.name !== 'string' ||
    row.name.length === 0 ||
    row.name.length > 255 ||
    typeof row.durationMs !== 'number' ||
    !Number.isSafeInteger(row.durationMs) ||
    row.durationMs <= 0 ||
    row.durationMs > VIDEO_LIMITS.durationMs ||
    (row.mime !== 'video/mp4' && row.mime !== 'video/quicktime' && row.mime !== 'video/webm') ||
    typeof row.data !== 'string' ||
    row.data.length > base64Limit
  )
    throw videoError('unavailable')
  const bytes = Buffer.from(row.data, 'base64')

  if (!bytes.length || bytes.length > VIDEO_LIMITS.bytes) throw videoError('unavailable')

  return { name: row.name, mime: row.mime, durationMs: row.durationMs, bytes }
}

export function videoArchive(root: string, getCipher: () => Cipher | null) {
  const removed = new Set<string>()

  return {
    async save(
      scope: VideoScope,
      { name, mime, bytes, durationMs }: LocalVideo,
      check: Check,
      id: string = randomUUID(),
    ) {
      check()
      const cipher = getCipher()

      if (!cipher) throw videoError('unavailable')
      if (!bytes.length || bytes.length > VIDEO_LIMITS.bytes) throw videoError('limit')
      if (!idPattern.test(id)) throw videoError('unavailable')
      const dir = room(root, scope)
      const current = () => {
        check()
        if (removed.has(dir)) throw videoError('unavailable')
      }
      const scopeKey = hash([scope.hub, scope.account, scope.team, scope.conversation])
      const target = join(dir, `${id}.sealed`)
      const temp = join(dir, `${randomUUID()}.tmp`)
      const sealed = cipher.seal(
        JSON.stringify({
          id,
          scope: scopeKey,
          name,
          mime,
          durationMs,
          data: bytes.toString('base64'),
        }),
      )

      if (!sealed.length || sealed.length > sealedLimit) throw videoError('unavailable')
      await mkdir(dir, { mode: 0o700, recursive: true })
      let committed = false

      try {
        current()
        await writeFile(temp, sealed, { mode: 0o600, flag: 'wx' })
        current()
        await link(temp, target)
        committed = true
        current()

        return id
      } catch (error) {
        if (committed) await rm(target, { force: true })
        throw error
      } finally {
        await rm(temp, { force: true })
      }
    },
    async list(scope: VideoScope, check: Check) {
      check()
      const dir = room(root, scope)
      const files = await readdir(dir, { withFileTypes: true }).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return []
          throw error
        },
      )

      check()
      if (removed.has(dir)) return []

      return files.flatMap((file) => {
        const id = file.name.slice(0, -7)

        return file.isFile() && file.name.endsWith('.sealed') && idPattern.test(id) ? [id] : []
      })
    },
    async read(scope: VideoScope, id: string, check: Check) {
      check()
      if (!idPattern.test(id)) return null
      const cipher = getCipher()

      if (!cipher) throw videoError('unavailable')
      const dir = room(root, scope)
      const sealed = await readSealed(join(dir, `${id}.sealed`), check)

      check()
      if (!sealed || removed.has(dir)) return null
      const scopeKey = hash([scope.hub, scope.account, scope.team, scope.conversation])

      return localVideo(JSON.parse(cipher.open(sealed)), id, scopeKey)
    },
    async remove(scope: VideoScope, id: string, check: Check) {
      check()
      if (idPattern.test(id)) await rm(join(room(root, scope), `${id}.sealed`), { force: true })
    },
    async removeConversation(scope: VideoScope, check: Check) {
      check()
      const dir = room(root, scope)

      removed.add(dir)
      await rm(dir, { force: true, recursive: true })
    },
  }
}
