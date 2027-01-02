// A typed Vault document's file on Desktop (MEP-561): checked by its bytes, sealed in the main
// process under a key of its own, uploaded before the entry that names it, and opened again only
// to save a copy the person asked for. Neither the bytes nor the key reach the window.
import { randomBytes, randomUUID } from 'node:crypto'

import { FILE_MIMES, MAX_FILE_BYTES } from './file.ts'
import { openFile, sealFile } from './seal.ts'

import type { FileRef } from './file.ts'

/** The kind a file's first bytes say it is, or null for anything but a PDF, JPEG or PNG. */
export function sniffMime(bytes: Buffer): (typeof FILE_MIMES)[number] | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png'

  return null
}

export class FileRefused extends Error {
  readonly code: 'too_large' | 'unsupported'

  constructor(code: 'too_large' | 'unsupported') {
    super(
      code === 'too_large' ? 'A document file holds at most 10 MiB.' : 'Use a PDF, JPEG or PNG.',
    )
    this.code = code
  }
}

type Upload = (route: string, sealed: Uint8Array) => Promise<unknown>

/** Seals and uploads `bytes` named `name`; returns the reference the entry body keeps. */
export async function uploadFile(
  userId: string,
  name: string,
  bytes: Buffer,
  upload: Upload,
): Promise<FileRef> {
  if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) throw new FileRefused('too_large')
  const mime = sniffMime(bytes)

  if (!mime) throw new FileRefused('unsupported')
  const object = randomUUID().toLowerCase()
  const key = randomBytes(32)

  await upload(`/mexerica-vault/files/${object}`, sealFile(key, { userId, object }, bytes))

  return { object, name, mime, size: bytes.length, key: key.toString('base64') }
}

/** Downloads and opens the file `ref` names; a file moved to another person or id does not open. */
export async function downloadFile(
  userId: string,
  ref: FileRef,
  download: (route: string) => Promise<Buffer>,
): Promise<Buffer> {
  const sealed = await download(`/mexerica-vault/files/${ref.object}`)
  const plain = openFile(Buffer.from(ref.key, 'base64'), { userId, object: ref.object }, sealed)

  if (plain.length !== ref.size) throw new Error('This file does not match its entry.')

  return plain
}

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
}

/** `name` ending in the extension of the kind its bytes were checked to be, never another. */
export function withExtension(name: string, mime: string): string {
  const extension = EXTENSIONS[mime] ?? ''
  const stem = name.replace(/\.[^./\\]*$/u, '')

  return name.toLowerCase().endsWith(extension) || (mime === 'image/jpeg' && /\.jpeg$/iu.test(name))
    ? name
    : `${stem || 'file'}${extension}`
}
