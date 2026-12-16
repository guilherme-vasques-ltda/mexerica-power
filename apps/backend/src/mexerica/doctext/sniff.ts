// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { inspectZipEntryNames } from './zip'

import type { DocKind } from './types'

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const PDF_MAGIC = Buffer.from('%PDF-')

const BINARY_MAGICS: readonly (readonly number[])[] = [
  [0x89, 0x50, 0x4e, 0x47], // PNG
  [0xff, 0xd8, 0xff], // JPEG
  [0x47, 0x49, 0x46, 0x38], // GIF
  [0x42, 0x4d], // BMP
  [0x00, 0x00, 0x01, 0x00], // ICO
  [0x49, 0x44, 0x33], // MP3 ID3
  [0x1a, 0x45, 0xdf, 0xa3], // EBML / WebM
  [0x4f, 0x67, 0x67, 0x53], // OGG
  [0x66, 0x4c, 0x61, 0x43], // FLAC
  [0x1f, 0x8b], // GZIP
  [0x42, 0x5a, 0x68], // BZIP2
  [0xfd, 0x37, 0x7a, 0x58, 0x5a], // XZ
  [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], // 7z
  [0x52, 0x61, 0x72, 0x21], // RAR
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0x4d, 0x5a], // PE/MZ
  [0x77, 0x4f, 0x46, 0x46], // WOFF
  [0x77, 0x4f, 0x46, 0x32], // WOFF2
]

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'jsonl',
  'xml',
  'yaml',
  'yml',
  'log',
  'ini',
  'toml',
  'conf',
  'env',
  'sql',
  'sh',
  'ts',
  'tsx',
  'js',
  'jsx',
  'py',
  'go',
  'rs',
  'java',
  'c',
  'cpp',
  'h',
  'css',
  'scss',
  'rtf',
])

const CSV_EXTENSIONS = new Set(['csv', 'tsv'])
const HTML_EXTENSIONS = new Set(['html', 'htm', 'xhtml'])
const LEGACY_OFFICE_EXTENSIONS = new Set(['doc', 'xls', 'ppt', 'dot', 'xlt', 'pot'])

function startsWithBytes(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.length < prefix.length) return false

  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false
  }

  return true
}

function isKnownBinaryMagic(bytes: Uint8Array): boolean {
  if (BINARY_MAGICS.some((magic) => startsWithBytes(bytes, magic))) return true
  // RIFF (WEBP / WAV / AVI)
  if (
    bytes.length >= 12 &&
    startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    (startsWithBytes(bytes.subarray(8), [0x57, 0x45, 0x42, 0x50]) ||
      startsWithBytes(bytes.subarray(8), [0x57, 0x41, 0x56, 0x45]) ||
      startsWithBytes(bytes.subarray(8), [0x41, 0x56, 0x49, 0x20]))
  ) {
    return true
  }
  // ISO Base Media (mp4 / mov / heic)
  if (bytes.length >= 12 && startsWithBytes(bytes.subarray(4), [0x66, 0x74, 0x79, 0x70])) {
    return true
  }

  return false
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.')

  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : ''
}

function isZipMagic(bytes: Uint8Array): boolean {
  return (
    startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06])
  )
}

function hasPdfHeader(bytes: Uint8Array): boolean {
  const head = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 1024)))

  return head.indexOf(PDF_MAGIC) >= 0
}

export function decodeTextBytes(bytes: Uint8Array, allowLegacyFallback = false): string | null {
  if (bytes.length === 0) return ''
  // UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(3))
    } catch {
      return null
    }
  }
  // UTF-16LE BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const body = bytes.subarray(2)

    return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('utf16le')
  }
  // UTF-16BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const body = bytes.subarray(2)
    const even = body.length - (body.length % 2)
    const swapped = new Uint8Array(even)

    for (let i = 0; i < even; i += 2) {
      swapped[i] = body[i + 1]!
      swapped[i + 1] = body[i]!
    }

    return Buffer.from(swapped).toString('utf16le')
  }

  // Reject binary NUL bytes in un-BOM'd streams.
  const sampleLen = Math.min(bytes.length, 8192)

  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0) return null
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    if (!allowLegacyFallback) return null

    try {
      return new TextDecoder('windows-1252').decode(bytes)
    } catch {
      return null
    }
  }
}

function sniffZipKind(bytes: Uint8Array, ext: string): DocKind | null {
  const names = inspectZipEntryNames(bytes)

  if (names) {
    const set = new Set(names)

    if (set.has('word/document.xml')) return 'docx'
    if (set.has('xl/workbook.xml')) return 'xlsx'
    if (set.has('ppt/presentation.xml')) return 'pptx'

    return null
  }
  // Corrupt or zip-bomb OOXML archives still carry Office extension so caller reports safe error.
  if (ext === 'docx' || ext === 'xlsx' || ext === 'pptx') return ext

  return null
}

export function sniffDocumentKind(
  bytes: Uint8Array,
  fileName: string,
  contentType?: string | null,
): DocKind | null {
  const ext = extensionOf(fileName)
  const mime = contentType?.split(';')[0]?.trim().toLowerCase() ?? ''

  if (mime.startsWith('image/') || mime.startsWith('audio/') || mime.startsWith('video/')) {
    return null
  }
  if (startsWithBytes(bytes, OLE2_MAGIC)) return 'legacy'
  if (hasPdfHeader(bytes)) return 'pdf'
  if (isZipMagic(bytes)) return sniffZipKind(bytes, ext)
  if (isKnownBinaryMagic(bytes)) return null
  if (LEGACY_OFFICE_EXTENSIONS.has(ext)) return 'legacy'

  const isExplicitTextExt =
    CSV_EXTENSIONS.has(ext) ||
    HTML_EXTENSIONS.has(ext) ||
    TEXT_EXTENSIONS.has(ext) ||
    mime.startsWith('text/')
  const decoded = decodeTextBytes(bytes, isExplicitTextExt)

  if (decoded === null) return null

  if (CSV_EXTENSIONS.has(ext) || mime === 'text/csv' || mime === 'text/tab-separated-values') {
    return 'csv'
  }
  if (HTML_EXTENSIONS.has(ext) || mime === 'text/html' || mime === 'application/xhtml+xml') {
    return 'html'
  }
  const trimmed = decoded.trimStart().toLowerCase()

  if (trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html')) return 'html'
  if (TEXT_EXTENSIONS.has(ext) || mime.startsWith('text/')) return 'text'
  // Fallback: plain readable UTF-8 text without extension.
  if (ext === '' && decoded.trim().length > 0) return 'text'

  return null
}
