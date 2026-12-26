// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { invalid, list, pathOf, row, text } from './convert-input.ts'
import { skillFolders } from './convert-skills.ts'
import { checkPaths } from './zip-rules.ts'

import type { MigrationBot } from '../../../shared/mexerica/bot-migration.ts'
import type { Assets, Note, Row } from './convert-input.ts'

type Files = MigrationBot['files']
type Context = { input: Assets; output: Assets; note: Note; native: boolean; transfer: boolean }

function avatar(value: unknown, prefix: string, { input, output, note }: Context) {
  if (value == null) return
  const path = pathOf(value)

  if (prefix && !path.startsWith(prefix)) invalid()
  const bytes = input.get(path)

  if (!bytes) return note('avatar', 'missing')
  if (bytes.length > 512 * 1024) return note('avatar', 'limit')
  const header = Buffer.from(bytes.subarray(0, 24))

  if (
    !/\.png$/iu.test(path) ||
    header.length < 24 ||
    header.toString('hex', 0, 8) !== '89504e470d0a1a0a'
  )
    return note('avatar', 'invalid')
  const dimensions = [header.readUInt32BE(16), header.readUInt32BE(20)]

  if (dimensions.some((n) => n === 0 || n > 2048)) return note('avatar', 'invalid')
  output.set(path, bytes)

  return path
}

function workspace(agent: Row, prefix: string, { input, note, native }: Context): Files {
  if (agent.files == null) {
    if (!native || agent.files === null) note('file', 'missing')

    return []
  }
  if (native) {
    const files = list(agent.files).map((value) => {
      const file = row(value)

      return { path: pathOf(file.path), destination: pathOf(file.destination) }
    })

    checkPaths(files.map(({ destination }) => destination))
    checkPaths(files.map(({ path }) => path))

    return files
  }
  const folder = pathOf(agent.files)

  if (folder !== `${prefix}files` && folder !== `${prefix}workspace`) invalid()
  const files: Files = []

  for (const path of input.keys()) {
    if (path.startsWith(`${folder}/`))
      files.push({ path, destination: path.slice(folder.length + 1) })
  }
  if (!files.length) note('file', 'missing')

  return files
}

function documentText(bytes: Uint8Array, kind: 'instructions' | 'routine', note: Note) {
  if (bytes.byteLength > 32_000) return note(kind, 'limit')
  try {
    const value = text(new TextDecoder('utf-8', { fatal: true }).decode(bytes))

    if (!value.trim()) return note(kind, 'invalid')
    if (value.length > 8000) return note(kind, 'limit')

    return value
  } catch {
    return note(kind, 'invalid')
  }
}

// A whole path only. Never change a substring of a longer name or URL.
function references(files: Files) {
  const paths = new Map<string, string>()
  const destinations = new Set<string>()

  for (const { path, destination } of files) {
    destinations.add(destination)
    if (destination.includes('}')) continue
    paths.set(path, destination)
    paths.set(`/workspace/${destination}`, destination)
    paths.set(`imported/${destination}`, destination)
  }

  return (value: string) => {
    if (value.length > 8000) return
    const message = value.replace(/[^\s"'\x60()[\]{}<>;,]+/gu, (word) => {
      // An exclamation mark or question mark can belong to the filename itself.
      for (let end = word.length; end > 0; end--) {
        const file = paths.get(word.slice(0, end))

        if (file) return `{{file:${file}}}${word.slice(end)}`
        if (!'.!?'.includes(word.charAt(end - 1))) break
      }

      return word
    })
    const expanded = message.replace(/\{\{file:([^{}]+)\}\}/gu, (marker, destination: string) =>
      destinations.has(destination) ? `imported/${'0'.repeat(36)}/${destination}` : marker,
    )

    if (!expanded.includes('{{file:') && expanded.length <= 8000) return message
  }
}

export function instructions(raw: unknown, note: Note) {
  const value = raw === undefined ? '' : text(raw)

  if (!value.trim()) note('instructions', 'missing')
  if (value.length <= 8000) return value
  note('instructions', 'limit')

  return ''
}

function readWorkspace(agent: Row, prefix: string, context: Context) {
  const { input, output, note, native, transfer } = context
  const files: Files = []
  const documents = transfer ? ['AGENTS.md', 'CLAUDE.md'] : ['INSTRUCTIONS.md']
  const candidates = new Map<string, string>()
  let event: string | undefined

  for (const file of workspace(agent, prefix, context)) {
    const bytes = input.get(file.path)

    if (!bytes) {
      note('file', 'missing')
      continue
    }
    if (!native && file.destination === 'EVENT-TASKS.md') {
      const task = documentText(bytes, 'routine', note)

      if (task) event = task
      note('routine', 'event')
      if (event) continue
    }
    if (!native && documents.includes(file.destination)) {
      const body = documentText(bytes, 'instructions', note)

      if (body) candidates.set(file.destination, body)
    }
    output.set(file.path, bytes)
    files.push(file)
  }
  note('file', 'limit', files.length - 5000)

  return { files, event, candidates, documents }
}

export function botAssets(agent: Row, context: Context) {
  const { note, native } = context
  const prefix = native ? '' : `agents/${pathOf(agent.key)}/`
  const { files, event, candidates, documents } = readWorkspace(agent, prefix, context)
  const link = references(files)
  const brief = native ? agent.instructions : agent.description
  const original = brief === undefined ? '' : text(brief)
  const full = documents.map((name) => candidates.get(name)).find(Boolean)
  const chosen = full ?? original

  if (full && [...candidates.values(), original].some((s) => s.trim() && s.trim() !== full.trim()))
    note('instructions', 'conflict')
  const linked = link(instructions(chosen, note))

  if (linked === undefined) note('instructions', 'invalid')
  const image = avatar(agent.avatar, prefix, context)
  const skills = skillFolders(agent, prefix, note)

  return {
    assets: { files, skills, instructions: linked ?? '', ...(image ? { avatar: image } : {}) },
    event,
    link,
  }
}
