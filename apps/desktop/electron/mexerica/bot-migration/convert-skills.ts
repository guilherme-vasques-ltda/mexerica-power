// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CORE_SCHEMA, load } from 'js-yaml'

import { keys, label, list, pathOf, row } from './convert-input.ts'

import type { MigrationBot } from '../../../shared/mexerica/bot-migration.ts'
import type { Assets, Note, Row } from './convert-input.ts'

type Skill = MigrationBot['skills'][number]
type Items = Pick<MigrationBot, 'skills' | 'avatar' | 'files'>

export function skillFolders(agent: Row, prefix: string, note: Note): Skill[] {
  const keyFor = keys('skill')
  const seen = new Set<string>()
  const skills: Skill[] = []

  if (agent.skills === undefined) note('skill', 'missing')
  for (const value of [...list(agent.skills), ...list(agent.moreSkills)]) {
    const native = prefix ? undefined : row(value)
    const directory = pathOf(native ? native.directory : value)
    const slug = directory.slice(directory.lastIndexOf('/') + 1)
    const key = native ? label(native.key) : slug

    if (prefix && directory !== `${prefix}skills/${slug}`) {
      note('skill', 'invalid')
      continue
    }
    if (seen.has(directory)) {
      note('skill', 'duplicate')
      continue
    }
    seen.add(directory)
    skills.push({ key: keyFor(key), directory })
  }
  note(
    'skill',
    'unsupported',
    list(agent.catalogSkills).length + list(agent.moreCatalogSkills).length,
  )

  return skills
}

function hasDescription(markdown: string) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(markdown)?.[1]

  if (!header) return false
  const document: unknown = load(header, { schema: CORE_SCHEMA })
  const description = row(document).description

  return typeof description === 'string' && Boolean(description.trim())
}

const canonical = (path: string) => path.normalize('NFC').toLowerCase()

// Reject both sides of an ambiguous subtree before looking at the contents.
function collisions(items: Items[]) {
  const roots = new Set<string>()
  const conflicts = new Set<string>()
  const paths = new Set<string>()

  for (const { directory } of items.flatMap((item) => item.skills)) {
    const path = canonical(directory)

    if (roots.has(path)) conflicts.add(path)
    roots.add(path)
  }
  for (const item of items) {
    for (const file of item.files) paths.add(canonical(file.path))
    if (item.avatar) paths.add(canonical(item.avatar))
  }
  for (const path of [...roots, ...paths]) {
    if (paths.has(path) && roots.has(path)) conflicts.add(path)
    for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1)) {
      const parent = path.slice(0, at)

      if (!roots.has(parent)) continue
      conflicts.add(parent)
      if (roots.has(path)) conflicts.add(path)
    }
  }

  return conflicts
}

function safeAttachment(relative: string) {
  return relative
    .split('/')
    .every(
      (part) =>
        part.trim() === part &&
        !part.includes('..') &&
        !/^\.(?:merge-fingerprint|ds_store)$/iu.test(part),
    )
}

function validate(entries: Assets, directory: string, available: number) {
  if (!entries.has(`${directory}/SKILL.md`)) return { reason: 'missing' as const }
  if (entries.size > 1000) return { reason: 'limit' as const }
  let size = 0

  try {
    for (const [path, data] of entries) {
      if (!safeAttachment(path.slice(directory.length + 1))) return { reason: 'invalid' as const }
      size += data.byteLength
      if (data.byteLength > 256 * 1024 || size > available) return { reason: 'limit' as const }
      const body = new TextDecoder('utf-8', { fatal: true }).decode(data)

      if (body.includes('\0')) return { reason: 'invalid' as const }
      if (path === `${directory}/SKILL.md` && !hasDescription(body))
        return { reason: 'invalid' as const }
    }
  } catch {
    return { reason: 'invalid' as const }
  }

  return { size }
}

function indexFolders(items: Items[], input: Assets) {
  const conflicts = collisions(items)
  const folders = new Map<string, Assets>()

  for (const item of items) {
    for (const { directory } of item.skills) {
      if (!conflicts.has(canonical(directory))) folders.set(directory, new Map())
    }
  }
  for (const [path, data] of input) {
    for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1)) {
      const own = folders.get(path.slice(0, at))

      if (own) {
        own.set(path, data)
        break
      }
    }
  }

  return folders
}

export function collectSkills(items: Items[], input: Assets, output: Assets, note: Note) {
  const folders = indexFolders(items, input)

  for (const item of items) {
    const accepted: Skill[] = []
    let budget = 2 * 1024 * 1024

    for (const skill of item.skills) {
      const entries = folders.get(skill.directory)

      if (!entries) {
        note('skill', 'conflict')
        continue
      }
      const check =
        accepted.length >= 64
          ? { reason: 'limit' as const }
          : validate(entries, skill.directory, budget)

      if (check.reason) {
        note('skill', check.reason)
        continue
      }
      budget -= check.size
      accepted.push(skill)
      for (const [path, data] of entries) output.set(path, data)
    }
    item.skills = accepted
  }
}
