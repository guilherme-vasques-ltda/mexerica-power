import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate'

import { fixedTemplate, launchArchive } from '../launch.ts'
import { materials, parseProduction, isPhoto, isClip } from '../production.ts'

import { MediaProblem } from './problem.ts'

import type { Production, Project } from '../production.ts'

const mime = new Map([
  ['jpg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
  ['mov', 'video/quicktime'],
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['m4a', 'audio/mp4'],
  ['ogg', 'audio/ogg'],
  ['flac', 'audio/flac'],
])
const limit = 128 * 1024 * 1024

// Keep the MOV container intact. A MIME alias is not a video transcode.
function canonical(file: Blob) {
  const name = file instanceof File ? file.name.toLowerCase() : ''
  const unknown = !file.type || file.type === 'application/octet-stream'

  if (
    ['audio/x-m4a', 'audio/m4a', 'audio/x-mp4'].includes(file.type) ||
    (unknown && name.endsWith('.m4a'))
  )
    return file.slice(0, file.size, 'audio/mp4')
  if (
    ['video/mov', 'video/x-quicktime', 'video/x-mov'].includes(file.type) ||
    (unknown && name.endsWith('.mov'))
  )
    return file.slice(0, file.size, 'video/quicktime')
  if (file.type === 'audio/x-wav') return file.slice(0, file.size, 'audio/wav')

  return file
}

function extension(file: Blob, plan: Production, key: string) {
  const asset = materials(plan).find((a) => a.id === key)

  if (!asset || !file.size) throw new MediaProblem(key, 'decode')
  let kind = 'audio/'

  if (isPhoto(asset)) kind = 'image/'
  else if (isClip(asset)) kind = 'video/'
  const ext = Array.from(mime).find(([, v]) => v === file.type)?.[0]

  if (!ext || !file.type.startsWith(kind)) throw new MediaProblem(key, 'decode')
  if (file.size > (kind === 'video/' ? limit : 20 * 1024 * 1024))
    throw new MediaProblem(key, 'size')

  return ext
}

export function bind(plan: Production, files: ReadonlyMap<string, Blob>, id: string, file?: Blob) {
  const next = new Map(files)

  if (file) {
    const clip = canonical(file)

    extension(clip, plan, id)
    next.set(id, clip)
  } else next.delete(id)
  if (Array.from(next.values()).reduce((total, f) => total + f.size, 0) > limit - 1024 * 1024)
    throw new MediaProblem(id, 'size')

  return next
}
const artworkVersion = 1

export class UnsupportedArtwork extends Error {}
function readPlan(text: string) {
  const { versaoArte, ...data } = JSON.parse(text) as Record<string, unknown>

  if (versaoArte !== undefined && versaoArte !== artworkVersion)
    throw new UnsupportedArtwork('Unsupported Motion artwork version')

  return parseProduction(data)
}

export async function packProject({ plan, files }: Project) {
  const data = fixedTemplate(plan.estilo) ? launchArchive(plan) : plan
  const entries: Record<string, Uint8Array> = {
    'projeto.json': strToU8(JSON.stringify({ ...data, versaoArte: artworkVersion })),
  }

  for (const [key, file] of files) {
    const ext = extension(canonical(file), plan, key)

    entries[`media/${key}.${ext}`] = new Uint8Array(await file.arrayBuffer())
  }
  const bytes = zipSync(entries, { level: 0 })

  if (bytes.length > limit) throw new Error('Motion project too large')

  return new Blob([new Uint8Array(bytes)], { type: 'application/zip' })
}

// Store-only archives. No extraction to disk or external lookups from a project.
export async function openProject(file: File): Promise<Project> {
  if (!file.size || file.size > limit) throw new Error('Invalid project')
  if (file.name.toLowerCase().endsWith('.json')) {
    if (file.size > 128 * 1024) throw new Error('Invalid script')

    return { plan: readPlan(await file.text()), files: new Map() }
  }
  let total = 0
  const seen = new Set<string>()
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      const { name, compression, size, originalSize } = entry

      total += size
      if (
        compression !== 0 ||
        size !== originalSize ||
        total > limit ||
        seen.size >= 65 ||
        seen.has(name) ||
        !(name === 'projeto.json'
          ? size <= 128 * 1024
          : /^media\/[\w-]{1,48}\.[a-z0-9]{3,4}$/.test(name))
      )
        throw new Error('Invalid archive')
      seen.add(name)

      return true
    },
  })

  if (!seen.has('projeto.json')) throw new Error('Missing project')
  const plan = readPlan(strFromU8(entries['projeto.json']))
  let files = new Map<string, Blob>()

  for (const [path, data] of Object.entries(entries)) {
    if (path === 'projeto.json') continue
    const [key, ext] = path.slice(6).split('.')

    if (files.has(key) || !mime.has(ext)) throw new Error('Unexpected media')
    files = bind(plan, files, key, new Blob([new Uint8Array(data)], { type: mime.get(ext) }))
  }

  return { plan, files }
}
