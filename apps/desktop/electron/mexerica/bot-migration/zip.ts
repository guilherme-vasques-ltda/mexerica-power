// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { crc32, deflateRawSync } from 'node:zlib'

import { Zip, ZipPassThrough } from 'fflate'

import {
  checkManifest,
  checkPath,
  checkPaths,
  checkSize,
  comparePaths,
  limits,
  MigrationZipLimitError,
} from './zip-rules.ts'

import type { MigrationManifest } from '../../../shared/mexerica/bot-migration.ts'
import type { ZipInputFile } from 'fflate'

export { readMigrationZip } from './zip-read.ts'
export { MigrationZipLimitError }

const manifestName = 'manifest.json'

function uploadManifest(manifest: MigrationManifest) {
  const { format, version, source, bots, chats } = manifest
  const json = JSON.stringify({
    format,
    version,
    source: { application: source.application, origin: source.origin },
    bots: bots.map(({ modelHint: _local, ...bot }) => bot),
    chats,
  })

  if (Buffer.byteLength(json) > limits.manifestBytes)
    throw new MigrationZipLimitError('ZIP manifest too large')

  return Buffer.from(json)
}

function checkAvatar(data: Uint8Array) {
  if (data.length > 512 * 1024) throw new MigrationZipLimitError('ZIP avatar too large')
  const header = Buffer.from(data.subarray(0, 24))

  if (header.length < 24 || header.toString('hex', 0, 8) !== '89504e470d0a1a0a')
    throw new Error('Invalid ZIP avatar')
  const width = header.readUInt32BE(16)
  const height = header.readUInt32BE(20)

  if (!width || !height || width > 2048 || height > 2048)
    throw new Error('Invalid ZIP avatar dimensions')
}

function inSkill(name: string, directories: Set<string>) {
  for (let i = name.indexOf('/'); i !== -1; i = name.indexOf('/', i + 1)) {
    if (directories.has(name.slice(0, i))) return true
  }

  return false
}

function selectedFiles(manifest: MigrationManifest, files: Map<string, Uint8Array>) {
  const json = uploadManifest(manifest)
  const selected = new Map<string, Uint8Array>([[manifestName, json]])
  const names = new Set<string>()
  const skills = new Set<string>()
  const avatars = new Set<string>()

  for (const bot of manifest.bots) {
    if (bot.avatar !== undefined) {
      names.add(bot.avatar)
      avatars.add(bot.avatar)
    }
    checkPaths(bot.files.map((file) => file.destination))
    for (const file of bot.files) names.add(file.path)
    for (const skill of bot.skills) {
      checkPath(skill.directory)
      skills.add(skill.directory)
      names.add(`${skill.directory}/SKILL.md`)
    }
  }
  if (skills.size) {
    for (const name of files.keys()) if (inSkill(name, skills)) names.add(name)
  }
  if (names.size + 1 > limits.entries) throw new MigrationZipLimitError('Too many ZIP entries')
  if (names.has(manifestName)) throw new Error('Reserved ZIP manifest path')
  let total = json.length

  for (const name of [...names].sort(comparePaths)) {
    const data = files.get(name)

    if (!data) throw new Error('Missing referenced ZIP file')
    total += data.length
    checkSize(name, data.length, total)
    if (avatars.has(name)) checkAvatar(data)
    selected.set(name, data)
  }
  checkPaths(selected.keys())
  checkManifest(selected.keys())

  return selected
}

// Compress one file at a time. Store it verbatim if deflate would violate the server's ratio.
function append(zip: Zip, filename: string, data: Uint8Array) {
  const mtime = new Date(2000, 0, 1)
  const packed = data.length > 128 ? deflateRawSync(data) : undefined

  if (!packed || packed.length >= data.length || packed.length * limits.ratio < data.length) {
    const file = new ZipPassThrough(filename)

    file.mtime = mtime
    zip.add(file)
    file.push(data, true)

    return
  }
  const file: ZipInputFile = {
    filename,
    mtime,
    size: data.length,
    crc: crc32(data),
    compression: 8,
  }

  zip.add(file)
  if (!file.ondata) throw new Error('Unable to write ZIP entry')
  file.ondata(null, packed, true)
}

export function writeMigrationZip(
  manifest: MigrationManifest,
  files: Map<string, Uint8Array>,
): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = []
  let size = 0
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    size += chunk.length
    if (size > limits.uploadBytes) throw new MigrationZipLimitError('ZIP too large')
    chunks.push(chunk)
  })

  for (const [name, data] of selectedFiles(manifest, files)) append(zip, name, data)
  zip.end()

  // Small pooled Buffers cannot be transferred from the worker.
  const output = new Uint8Array(size)
  let at = 0

  for (const chunk of chunks) {
    output.set(chunk, at)
    at += chunk.length
  }

  return output
}
