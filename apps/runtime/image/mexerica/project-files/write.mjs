// Mexerica (MEP-2716): the changes one request prepares, in a staging folder of its own over the
// project's copy. Nothing here touches the copy or the person's folder, and nothing is run. What a
// file held when it was first changed is kept, so a file changed meanwhile is not saved over.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const MAX_BYTES = 2_000_000
const MAX_FILES = 50
const BASE_FILE = '.mexerica-base.json'
/** Present once the summary was shown: nothing more enters that request. */
const CLOSED_FILE = '.mexerica-closed'
const NOT_HERE = 'This file cannot be changed here.'

export const digestOf = (text) => createHash('sha256').update(text).digest('hex')

export function readBases(staging) {
  try {
    return JSON.parse(fs.readFileSync(path.join(staging, BASE_FILE), 'utf8'))
  } catch {
    return {}
  }
}

export const closeStaging = (staging) => fs.writeFileSync(path.join(staging, CLOSED_FILE), '')

/** A regular file of `layer` reached through no link, or null when there is none. */
export function fileIn(layer, parts) {
  const full = path.join(layer, ...parts)
  const found = fs.lstatSync(full, { throwIfNoEntry: false })

  if (!found) return null
  if (!found.isFile() || found.nlink > 1 || fs.realpathSync.native(full) !== full)
    throw new Error(NOT_HERE)

  return fs.readFileSync(full, 'utf8')
}

/** Writes inside `layer`, making each folder itself so that none on the way is a link. */
export function writeInto(layer, parts, content) {
  let folder = layer

  for (const part of parts.slice(0, -1)) {
    folder = path.join(folder, part)
    if (!fs.lstatSync(folder, { throwIfNoEntry: false })) fs.mkdirSync(folder)
    if (fs.realpathSync.native(folder) !== folder || !fs.statSync(folder).isDirectory())
      throw new Error(NOT_HERE)
  }
  fileIn(layer, parts)
  const fd = fs.openSync(
    path.join(folder, parts.at(-1)),
    fs.constants.O_WRONLY | fs.constants.O_CREAT | (fs.constants.O_NOFOLLOW ?? 0),
  )

  try {
    fs.ftruncateSync(fd)
    fs.writeFileSync(fd, content)
  } finally {
    fs.closeSync(fd)
  }
}

export function mexericaProjectWrites({ layers, redact, repoOf, partsOf }) {
  const [staging, ...below] = layers
  const target = (repo, name) => {
    const parts = [repoOf(repo), ...partsOf(name)]

    if (parts.length < 2) throw new Error('Name a file.')
    if (fs.existsSync(path.join(staging, CLOSED_FILE)))
      throw new Error('This request is closed: its changes are waiting for the person.')

    return parts
  }
  const under = (parts) => {
    for (const layer of below) {
      const text = fileIn(layer, parts)

      if (text !== null) return text
    }

    return null
  }
  /** The Agent never saw a covered secret, so it cannot keep it, nor may a guess at it be answered. */
  const noSecrets = (text) => {
    if (text !== null && redact(text) !== text)
      throw new Error('This file holds secrets and cannot be changed here.')
    // Bytes that are not text as read here would be lost when written back.
    if (text !== null && /[\0\uFFFD]/.test(text))
      throw new Error('Only a text file can be changed here.')
  }
  const prepare = (parts, content) => {
    if (typeof content !== 'string' || content.includes('\0'))
      throw new Error('Only text can be written.')
    if (Buffer.byteLength(content) > MAX_BYTES) throw new Error('This file is too large.')
    if (content.includes('[REDACTED:')) throw new Error('A covered secret cannot be written back.')
    const held = under(parts)

    noSecrets(held)
    const key = parts.join('/')
    const bases = readBases(staging)

    if (!Object.hasOwn(bases, key)) {
      if (Object.keys(bases).length >= MAX_FILES) throw new Error('Too many files in one request.')
      bases[key] = held === null ? null : digestOf(held)
    }
    writeInto(staging, parts, content)
    fs.writeFileSync(path.join(staging, BASE_FILE), JSON.stringify(bases))

    return `Prepared ${key}. It is saved only after the person confirms.`
  }

  return {
    write_file: ({ repo, path: name, content }) => prepare(target(repo, name), content),
    edit_file: ({ repo, path: name, old_text: old, new_text: next }) => {
      const parts = target(repo, name)
      const text = fileIn(staging, parts) ?? under(parts)

      if (text === null) throw new Error('There is no such file.')
      noSecrets(text)
      if (typeof old !== 'string' || !old || typeof next !== 'string')
        throw new Error('Say which text to replace.')
      const pieces = text.split(old)

      if (pieces.length !== 2) throw new Error('The text to replace must occur exactly once.')

      return prepare(parts, pieces.join(next))
    },
  }
}
