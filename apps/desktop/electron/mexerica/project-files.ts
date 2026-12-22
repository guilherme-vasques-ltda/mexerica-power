// Searching and showing the files of the projects on this computer (MEP-1560). Which projects
// there are comes from the server, as the person sees them; the folder comes from this computer.
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import path from 'node:path'

import { folderIdentity, relativeFolder, safeFolder } from '../project-workspaces/paths.ts'

import { isSecretName } from './checkpoints/limits.ts'
import { walk } from './checkpoints/walk.ts'

import type {
  ProjectFileHit,
  ProjectFilesFound,
  ProjectFilesOperation,
} from '../../shared/mexerica/project-files.ts'

const MB = 1024 * 1024

export const FILE_SEARCH = {
  hits: 20,
  fileBytes: MB,
  totalBytes: 48 * MB,
  entries: 20_000,
  depth: 20,
  ms: 5_000,
  lineChars: 200,
}

type LocalProject = { id: string; name: string; folder: string }
export type ProjectFilesDeps = {
  projects: () => Promise<LocalProject[]>
  /** Where the project is here, or null when the chosen folder moved. */
  localFolder: (target: { projectId: string; folder: string }) => Promise<string | null>
  reveal: (file: string) => void
  limits?: typeof FILE_SEARCH
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const everyWord = (text: string, words: string[]) => words.every((word) => text.includes(word))

/** The project's folder on this computer, when it is really one and not a link. */
async function rootOf(project: LocalProject, deps: ProjectFilesDeps) {
  try {
    const folder = await deps.localFolder({ projectId: project.id, folder: project.folder })

    return folder === null ? null : (await folderIdentity(folder)).path
  } catch {
    return null
  }
}

async function readText(file: string, max: number) {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))

  try {
    const stat = await handle.stat()

    if (!stat.isFile() || stat.size > max) return null
    const bytes = await handle.readFile()

    return bytes.subarray(0, 8_000).includes(0) ? null : bytes.toString('utf8')
  } finally {
    await handle.close()
  }
}

function firstLine(text: string, words: string[], max: number) {
  if (!everyWord(text.toLowerCase(), words)) return null
  const lines = text.split(/\r?\n/u)
  const at = lines.findIndex((line) => everyWord(line.toLowerCase(), words))

  if (at < 0) return null
  const line = lines[at].trim()
  const start = Math.max(0, line.toLowerCase().indexOf(words[0]) - 40)

  return { line: at + 1, text: line.slice(start, start + max) }
}

let running: AbortController | undefined

/** One search at a time: what the person types next stops the one before. */
async function searchFiles(query: string, deps: ProjectFilesDeps): Promise<ProjectFilesFound> {
  const limits = deps.limits ?? FILE_SEARCH
  const typed = query.trim().slice(0, 200)

  if (typed.length < 2) throw new Error('Search with 2 characters or more')
  running?.abort()
  running = new AbortController()
  const { signal } = running
  const names = plain(typed).split(/\s+/u).filter(Boolean)
  const words = typed.toLowerCase().split(/\s+/u)
  const deadline = Date.now() + limits.ms
  const named: ProjectFileHit[] = []
  const inside: ProjectFileHit[] = []
  const texts: { hit: ProjectFileHit; file: string; size: number }[] = []
  const away: string[] = []
  let partial = false

  for (const project of await deps.projects()) {
    signal.throwIfAborted()
    const root = await rootOf(project, deps)

    if (!root) {
      away.push(project.name)
      continue
    }
    if (Date.now() > deadline) {
      partial = true
      continue
    }
    const scan = await walk(root, [], { entries: limits.entries, depth: limits.depth })

    partial ||= scan.partial
    for (const [rel, entry] of Object.entries(scan.entries)) {
      if (entry.kind !== 'file') continue
      const hit = { projectId: project.id, project: project.name, path: rel }

      if (everyWord(plain(rel), names)) named.push(hit)
      else if (entry.size <= limits.fileBytes && !isSecretName(path.posix.basename(rel)))
        texts.push({ hit, file: path.join(root, rel), size: entry.size })
    }
  }
  // A name that has the words comes before one that only sits in a folder with them.
  const byName = (hit: ProjectFileHit) => everyWord(plain(path.posix.basename(hit.path)), names)

  named.sort((a, b) => Number(byName(b)) - Number(byName(a)))
  let bytes = 0

  for (const { hit, file, size } of texts) {
    signal.throwIfAborted()
    if (named.length + inside.length > limits.hits) break
    if (Date.now() > deadline || bytes + size > limits.totalBytes) {
      partial = true
      break
    }
    bytes += size
    try {
      const text = await readText(file, limits.fileBytes)
      const found = text === null ? null : firstLine(text, words, limits.lineChars)

      if (found) inside.push({ ...hit, ...found })
    } catch {
      partial = true
    }
  }
  const hits = [...named, ...inside]

  return { hits: hits.slice(0, limits.hits), more: hits.length > limits.hits, partial, away }
}

async function revealFile(
  op: Extract<ProjectFilesOperation, { kind: 'revealFile' }>,
  deps: ProjectFilesDeps,
) {
  const project = (await deps.projects()).find((item) => item.id === op.projectId)
  const root = project && (await rootOf(project, deps))

  if (!root) throw new Error('The project folder is not on this computer')
  const rel = relativeFolder(op.path)
  const file = path.join(await safeFolder(root, path.posix.dirname(rel)), path.posix.basename(rel))

  if (!(await lstat(file)).isFile()) throw new Error('Not a file')
  deps.reveal(file)

  return true
}

export const runProjectFiles = (op: ProjectFilesOperation, deps: ProjectFilesDeps) =>
  op.kind === 'searchFiles' ? searchFiles(op.query, deps) : revealFile(op, deps)
