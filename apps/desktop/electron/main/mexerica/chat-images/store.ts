import { createHash, randomUUID } from 'node:crypto'
import {
  accessSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import { imageId } from './input.ts'
import { MAX_STORED_CHAT_IMAGE_BYTES } from './provider-contract.ts'

import type {
  ChatImageAttachment,
  ChatImageOrigin,
  ChatImageScope,
} from '../../../../shared/mexerica/chat-images.ts'

type ImageOwner = { api: string; userId: string }
type Cipher = {
  available: () => boolean
  seal: (value: string) => Buffer
  open: (value: Buffer) => string
}
const MAX_IMAGES = 16
const MAX_SEALED = Math.ceil(MAX_STORED_CHAT_IMAGE_BYTES / 3) * 4 + 4096
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fileName = (id: string) => `${id}.sealed`
const binding = (conversation: string, id: string) => `${conversation}:${id}:`
const originMarker = '=;image-origin-v1:'

function decodeImage(value: string): { bytes: Buffer; origin?: ChatImageOrigin } | null {
  const boundary = value.indexOf(originMarker)
  const data = boundary < 0 ? value : value.slice(0, boundary)

  if (data.length > Math.ceil(MAX_STORED_CHAT_IMAGE_BYTES / 3) * 4) return null
  const bytes = Buffer.from(data, 'base64')

  if (!bytes.length || bytes.length > MAX_STORED_CHAT_IMAGE_BYTES) return null
  if (boundary < 0) return { bytes }
  const metadata = value.slice(boundary + originMarker.length)

  if (metadata.length > 512) return { bytes }
  try {
    const { provider, model, operation } = JSON.parse(metadata) as Partial<ChatImageOrigin>

    if (
      (provider === 'gemini' || provider === 'meta' || provider === 'grok') &&
      typeof model === 'string' &&
      /^[a-zA-Z0-9_.-]{1,160}$/u.test(model) &&
      (operation === 'create' || operation === 'edit')
    )
      return { bytes, origin: { provider, model, operation } }
  } catch {
    return { bytes }
  }

  return { bytes }
}

export function imageConversation(owner: ImageOwner, scope: ChatImageScope) {
  return digest([owner.api, owner.userId, scope.teamId, scope.sessionId])
}

export function createChatImageStore(root: string, cipher: Cipher) {
  function directory(conversation: string, create = false) {
    const dir = path.join(root, conversation)

    for (const folder of [root, dir]) {
      if (create) mkdirSync(folder, { mode: 0o700, recursive: true })
      const stat = lstatSync(folder, { throwIfNoEntry: false })

      if (!stat) return null
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid image storage')
    }

    return dir
  }

  function list(conversation: string): ChatImageAttachment[] {
    const dir = directory(conversation)

    if (!dir) return []

    return readdirSync(dir, { withFileTypes: true })
      .filter((file) => file.isFile() && file.name.endsWith('.sealed'))
      .flatMap(({ name }) => {
        const id = name.slice(0, -7)
        const stat = lstatSync(path.join(dir, name), { throwIfNoEntry: false })

        return imageId(id) && stat?.isFile() && stat.nlink === 1
          ? [{ id, createdAt: stat.mtimeMs }]
          : []
      })
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  function read(
    conversation: string,
    id: string,
    limit = MAX_STORED_CHAT_IMAGE_BYTES,
  ): { bytes: Buffer; origin?: ChatImageOrigin } | null {
    const dir = directory(conversation)

    if (!dir || !cipher.available() || !imageId(id)) return null
    const file = path.join(dir, fileName(id))
    const entry = lstatSync(file, { throwIfNoEntry: false })

    if (!entry?.isFile() || entry.nlink !== 1) return null
    const flags: { O_NOFOLLOW?: number } = constants
    const fd = openSync(file, constants.O_RDONLY | (flags.O_NOFOLLOW ?? 0))

    try {
      const stat = fstatSync(fd)

      if (!stat.isFile() || stat.nlink !== 1 || stat.size > Math.ceil(limit / 3) * 4 + 4096)
        return null
      const sealed = Buffer.alloc(stat.size)

      if (readSync(fd, sealed, 0, sealed.length, 0) !== sealed.length) return null
      const value = cipher.open(sealed)
      const prefix = binding(conversation, id)

      const image = value.startsWith(prefix) ? decodeImage(value.slice(prefix.length)) : null

      return image && image.bytes.length <= limit ? image : null
    } finally {
      closeSync(fd)
    }
  }

  return {
    available: cipher.available,
    list,
    reserve(conversation: string) {
      const dir = directory(conversation, true)

      if (!dir || !cipher.available()) throw new Error('Image storage is unavailable')
      accessSync(dir, constants.W_OK)

      return list(conversation).length < MAX_IMAGES
    },
    save(conversation: string, bytes: Buffer, origin?: ChatImageOrigin): ChatImageAttachment {
      if (!bytes.length || bytes.length > MAX_STORED_CHAT_IMAGE_BYTES)
        throw new Error('Invalid image size')
      const dir = directory(conversation, true)

      if (!dir || !cipher.available()) throw new Error('Image storage is unavailable')
      const id = randomUUID()
      const file = path.join(dir, fileName(id))
      const temp = path.join(dir, `${id}.pending`)

      try {
        const metadata = origin ? originMarker + JSON.stringify(origin) : ''
        const sealed = cipher.seal(binding(conversation, id) + bytes.toString('base64') + metadata)

        if (sealed.length > MAX_SEALED) throw new Error('Invalid image size')
        writeFileSync(temp, sealed, { mode: 0o600, flag: 'wx' })
        renameSync(temp, file)
      } finally {
        rmSync(temp, { force: true })
      }

      return { id, createdAt: lstatSync(file).mtimeMs, ...(origin && { origin }) }
    },
    read(conversation: string, id: string, limit?: number) {
      return read(conversation, id, limit)?.bytes ?? null
    },
    readOrigin(conversation: string, id: string) {
      return read(conversation, id)?.origin ?? null
    },
    remove(conversation: string, id: string) {
      const dir = directory(conversation)

      if (!dir || !imageId(id)) return false
      rmSync(path.join(dir, fileName(id)), { force: true })

      return true
    },
    clear(conversation: string) {
      const dir = directory(conversation)

      if (dir) rmSync(dir, { recursive: true, force: true })
    },
  }
}
