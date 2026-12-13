// The file a typed Vault document holds (MEP-561): sealed apart, under its own key, by reference.

// eslint-disable-next-line no-control-regex
const CONTROL_OR_NEWLINE = /[\u0000-\u001F\u007F]/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const MAX_FILE_BYTES = 10 * 1024 * 1024

/** The file a document holds: encrypted apart, under its own key, by reference only. */
export type FileRef = { object: string; name: string; mime: string; size: number; key: string }
export const FILE_MIMES = ['application/pdf', 'image/jpeg', 'image/png'] as const

const FILE_KEYS = new Set(['object', 'name', 'mime', 'size', 'key'])

const BASE64_KEY = /^[A-Za-z0-9+/]{43}=$/

const validObject = (object: unknown): object is string =>
  typeof object === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(object)
const validFileName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name.trim().length > 0 &&
  name.length <= 255 &&
  !CONTROL_OR_NEWLINE.test(name)
const validMime = (mime: unknown): mime is string =>
  typeof mime === 'string' && (FILE_MIMES as readonly string[]).includes(mime)
const validSize = (size: unknown): size is number =>
  typeof size === 'number' && Number.isInteger(size) && size >= 1 && size <= MAX_FILE_BYTES
const validKey = (key: unknown): key is string => typeof key === 'string' && BASE64_KEY.test(key)

export function checkFile(file: unknown): FileRef | null {
  if (!isRecord(file) || Object.keys(file).some((k) => !FILE_KEYS.has(k))) return null
  const { object, name, mime, size, key } = file

  if (
    !validObject(object) ||
    !validFileName(name) ||
    !validMime(mime) ||
    !validSize(size) ||
    !validKey(key)
  )
    return null

  return { object, name: name.trim(), mime, size, key }
}
