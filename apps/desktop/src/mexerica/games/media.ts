import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import { readFileAsDataUrl } from '../mcp-icon-raster.ts'

import { isGame, parseProposal } from './project.ts'

import type { Game } from './project.ts'

export const pictureSlots = ['background', 'hero', 'gem', 'hazard'] as const
export const mediaSlots = [...pictureSlots, 'voice', 'hit', 'pickup', 'win'] as const
export type MediaSlot = (typeof mediaSlots)[number]
export type GameMedia = Partial<Record<MediaSlot, string>>

export const fileLimit = 4 * 1024 * 1024
const totalLimit = 16 * 1024 * 1024
const jsonLimit = 32 * 1024
const mime = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
])

export const picture = (slot: MediaSlot) => pictureSlots.some((s) => s === slot)
export const accepts = (slot: MediaSlot) =>
  picture(slot) ? ['image/png', 'image/jpeg', 'image/webp'] : ['audio/mpeg', 'audio/wav']

function format(bytes: Uint8Array) {
  const starts = (...numbers: number[]) => numbers.every((n, i) => bytes[i] === n)
  const tag = (start: number) => String.fromCharCode(...bytes.subarray(start, start + 4))

  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return 'png'
  if (starts(255, 216, 255)) return 'jpg'
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') return 'webp'
  if (tag(0) === 'RIFF' && tag(8) === 'WAVE') return 'wav'
  if (starts(73, 68, 51) || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return 'mp3'

  throw new Error('Unsupported media')
}

function validate(slot: MediaSlot, bytes: Uint8Array, declared: string) {
  const extension = format(bytes)
  const type = mime.get(extension)
  const canonical = declared === 'audio/x-wav' ? 'audio/wav' : declared

  if (
    !type ||
    !mediaSlots.includes(slot) ||
    !accepts(slot).includes(type) ||
    (canonical && canonical !== type && canonical !== 'application/octet-stream') ||
    bytes.length > fileLimit
  )
    throw new Error('Invalid game media')

  return { type, extension }
}

async function decode(slot: MediaSlot, bytes: Uint8Array, declared: string) {
  const { type } = validate(slot, bytes, declared)
  const file = new Blob([new Uint8Array(bytes)], { type })

  if (picture(slot)) {
    const bitmap = await createImageBitmap(file)
    const pixels = bitmap.width * bitmap.height

    bitmap.close()
    if (pixels < 1 || pixels > 16_777_216) throw new Error('Invalid image size')
  } else {
    const decoder = new OfflineAudioContext(1, 1, 44100)
    const audio = await decoder.decodeAudioData(await file.arrayBuffer())

    if (!audio.length) throw new Error('Empty audio')
  }

  return readFileAsDataUrl(file)
}

function byteCount(url: string) {
  const encoded = url.length - url.indexOf(',') - 1

  const padding = Number(url.endsWith('==')) + Number(url.endsWith('='))

  return (encoded * 3) / 4 - padding
}

// Validate a local draft without constructing eight bitmaps/audio buffers on every read.
export function isGameMedia(value: unknown): value is GameMedia {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    return false
  let total = 0

  for (const [slot, url] of Object.entries(value)) {
    if (!mediaSlots.some((key) => key === slot) || typeof url !== 'string') return false
    if (!accepts(slot as MediaSlot).some((type) => url.startsWith(`data:${type};base64,`)))
      return false
    const count = byteCount(url)

    total += count
    if (!Number.isInteger(count) || count < 1 || count > fileLimit || total > totalLimit)
      return false
    if (!/^[a-zA-Z0-9+/]+={0,2}$/u.test(url.slice(url.indexOf(',') + 1))) return false
  }

  return true
}

export async function changeAsset(media: GameMedia, slot: MediaSlot, file?: Blob) {
  const { [slot]: _previous, ...others } = media
  const next: GameMedia = others

  if (!file) return next
  const used = Object.values(next).reduce((n, url) => n + byteCount(url), 0)

  if (!file.size || file.size > fileLimit || used + file.size > totalLimit)
    throw new Error('Game media size limit')

  next[slot] = await decode(slot, new Uint8Array(await file.arrayBuffer()), file.type)

  return next
}

// No URLs, original filenames, provider ids or credentials travel with the editable project.
export function gameArchive(game: Game, media: GameMedia): Uint8Array<ArrayBuffer> {
  const entries: Record<string, Uint8Array> = { 'project.json': strToU8(JSON.stringify(game)) }

  if (!isGame(game) || !isGameMedia(media) || entries['project.json'].length > jsonLimit)
    throw new Error('Invalid game')
  for (const [key, value] of Object.entries(media)) {
    const slot = key as MediaSlot
    const header = value.slice(5, value.indexOf(';'))

    const raw = atob(value.slice(value.indexOf(',') + 1))
    const bytes = new Uint8Array(raw.length)

    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)

    const { extension } = validate(slot, bytes, header)

    entries[`media/${key}.${extension}`] = bytes
  }

  return new Uint8Array(zipSync(entries, { level: 0 }))
}

function project(text: string) {
  const value = parseProposal(text)

  if (!isGame(value)) throw new Error('Invalid game project')

  return value
}

export async function readGameFile(file: File): Promise<{ game: Game; media: GameMedia }> {
  if (!file.name.toLowerCase().endsWith('.zip')) {
    if (file.size > jsonLimit) throw new Error('Project is too large')

    return { game: project(await file.text()), media: {} }
  }
  if (file.size > totalLimit + jsonLimit + 4096) throw new Error('Archive is too large')

  // Only the uncompressed, bounded entries written above. Check before fflate allocates.
  let total = 0
  const seen = new Set<string>()
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: ({ name, compression, originalSize, size }) => {
      if (compression !== 0 || !size || originalSize !== size)
        throw new Error('Unexpected compression')
      if (name === 'project.json' && size <= jsonLimit && !seen.has(name)) {
        seen.add(name)

        return true
      }
      const match = /^media\/([a-z]+)\.([a-z0-9]+)$/u.exec(name)
      const slot = match?.[1] as MediaSlot

      total += size
      if (
        !match ||
        !mediaSlots.includes(slot) ||
        !mime.has(match[2]) ||
        seen.has(slot) ||
        size > fileLimit ||
        total > totalLimit
      )
        throw new Error('Unexpected media entry')
      seen.add(slot)

      return true
    },
  })

  if (!seen.has('project.json')) throw new Error('Missing game')
  const game = project(strFromU8(entries['project.json']))
  const media: GameMedia = {}

  for (const [path, bytes] of Object.entries(entries)) {
    if (path === 'project.json') continue
    const [key, ext] = path.slice(6).split('.')

    const type = mime.get(ext)

    if (!type) throw new Error('Unknown media')
    media[key as MediaSlot] = await decode(key as MediaSlot, bytes, type)
  }

  return { game, media }
}
