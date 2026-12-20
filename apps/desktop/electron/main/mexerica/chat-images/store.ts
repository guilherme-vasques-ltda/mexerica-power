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
import { MAX_CHAT_IMAGE_BYTES } from './provider.ts'

import type {
  ChatImageAttachment,
  ChatImageScope,
} from '../../../../src/mexerica/chat-images/contract.ts'

type ImageOwner = { api: string; userId: string }
type Cipher = {
  available: () => boolean
  seal: (value: string) => Buffer
  open: (value: Buffer) => string
}
const MAX_IMAGES = 16
const MAX_SEALED = Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4 + 4096
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fileName = (id: string) => `${id}.sealed`
const binding = (conversation: string, id: string) => `${conversation}:${id}:`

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

  return {
    available: cipher.available,
    list,
    reserve(conversation: string) {
      const dir = directory(conversation, true)

      if (!dir || !cipher.available()) throw new Error('Image storage is unavailable')
      accessSync(dir, constants.W_OK)

      return list(conversation).length < MAX_IMAGES
    },
    save(conversation: string, bytes: Buffer): ChatImageAttachment {
      const dir = directory(conversation, true)

      if (!dir || !cipher.available()) throw new Error('Image storage is unavailable')
      const id = randomUUID()
      const file = path.join(dir, fileName(id))
      const temp = path.join(dir, `${id}.pending`)

      try {
        const sealed = cipher.seal(binding(conversation, id) + bytes.toString('base64'))

        writeFileSync(temp, sealed, { mode: 0o600, flag: 'wx' })
        renameSync(temp, file)
      } finally {
        rmSync(temp, { force: true })
      }

      return { id, createdAt: lstatSync(file).mtimeMs }
    },
    read(conversation: string, id: string) {
      const dir = directory(conversation)

      if (!dir || !cipher.available() || !imageId(id)) return null
      const file = path.join(dir, fileName(id))
      const entry = lstatSync(file, { throwIfNoEntry: false })

      if (!entry?.isFile() || entry.nlink !== 1) return null
      const flags: { O_NOFOLLOW?: number } = constants
      const fd = openSync(file, constants.O_RDONLY | (flags.O_NOFOLLOW ?? 0))

      try {
        const stat = fstatSync(fd)

        if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_SEALED) return null
        const sealed = Buffer.alloc(stat.size)

        if (readSync(fd, sealed, 0, sealed.length, 0) !== sealed.length) return null
        const value = cipher.open(sealed)
        const prefix = binding(conversation, id)

        if (!value.startsWith(prefix)) return null
        const bytes = Buffer.from(value.slice(prefix.length), 'base64')

        return bytes.length > 0 && bytes.length <= MAX_CHAT_IMAGE_BYTES ? bytes : null
      } finally {
        closeSync(fd)
      }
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
