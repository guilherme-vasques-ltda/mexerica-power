import { BOT_FOLDERS } from './types'

import type { BotFolder } from './types'

const MAX_NAME_BYTES = 255
const MAX_DEPTH = 8
// The path separators of every system and the characters Windows refuses; control characters apart.
const FORBIDDEN = /[/\\:*?"<>|]/u

function hasControl(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)

    if (code < 0x20 || code === 0x7f) return true
  }

  return false
}

function validSegment(segment: string): boolean {
  return (
    segment.length > 0 &&
    segment !== '.' &&
    segment !== '..' &&
    segment.trim() === segment &&
    !segment.endsWith('.') &&
    !FORBIDDEN.test(segment) &&
    !hasControl(segment) &&
    Buffer.byteLength(segment) <= MAX_NAME_BYTES
  )
}

/** The folders `dayFolder` dates, at any of its levels: "midias/2026", "midias/2026/12/10". */
const DATED_MEDIA = /^midias\/\d{4}(\/\d{2}){0,2}$/u

/** A file name as it is kept: one segment, NFC, without separators or control characters. */
export function fileName(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const name = input.normalize('NFC')

  return validSegment(name) ? name : null
}

/** A folder inside a group's or team's space: free, "" being its top. */
export function sharedFolder(input: unknown): string | null {
  if (input === '') return ''
  if (typeof input !== 'string') return null
  const segments = input.normalize('NFC').split('/')

  if (segments.length > MAX_DEPTH || !segments.every(validSegment)) return null

  return segments.join('/')
}

/**
 * A folder inside a bot's space: a fixed folder, free subfolders under the generated side
 * (artifacts and its old name gerados), and dated ones under midias. The folder lives in the
 * database alone and never becomes part of a path or object key.
 */
export function botFolder(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const segments = input.normalize('NFC').split('/')
  const [root, ...rest] = segments

  if (!BOT_FOLDERS.includes(root as BotFolder)) return null
  if (DATED_MEDIA.test(segments.join('/'))) return segments.join('/')
  if (rest.length > 0 && root !== 'gerados' && root !== 'artifacts') return null
  if (segments.length > MAX_DEPTH || !rest.every(validSegment)) return null

  return segments.join('/')
}
