// Mexerica (MEP-2716): the only tools of an answer in a project's shared conversation that can see
// files. An MCP server over the project's own copy on the sender's computer: it reads, lists and
// searches the repositories there, never follows a link, never leaves the copy, and covers secrets.
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { pathToFileURL } from 'node:url'

import { mexericaProjectWrites } from './write.mjs'

const MAX_BYTES = 2_000_000
const ONLY_PROJECT = 'Only the files of this project can be read.'
/** Never read nor listed, in any letter case: git's own, the engines' settings and key files. */
const CLOSED =
  /^(?:\.git|\.claude|\.codex|\.mcp\.json|\.envrc|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/** Never written either: git's own files and hooks, and key files. No confirmation lifts these. */
const NEVER_WRITTEN =
  /^(?:\.git|\.gitattributes|\.gitmodules|\.husky|\.githooks|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/** A part of a path that no system reads as another name: no stream, short name, tail dot or space. */
const oneName = (part) =>
  part !== '' && part !== '.' && part !== '..' && !/[:\\\0]|[. ]$|~\d/.test(part)

export const plainPart = (part) => oneName(part) && !CLOSED.test(part)

/** The AI's and the editor's settings may be prepared, unseen; they start unticked (changes.mjs). */
export const writablePart = (part) => oneName(part) && !NEVER_WRITTEN.test(part)

/**
 * `staging` holds what this request prepares and `saved` what the person already said yes to; each
 * lies over the copy of the commit. Without `staging` nothing here can write.
 */
export function mexericaProjectFiles(folder, redact, { staging, saved, ...hooks } = {}) {
  const root = fs.realpathSync.native(folder)
  const layers = [staging, saved]
    .filter(Boolean)
    .map((one) => fs.realpathSync.native(one))
    .concat(root)
  const refused = () => new Error(ONLY_PROJECT)
  const partsOf = (name, allowed = plainPart) => {
    const parts = name === undefined || name === '' || name === '.' ? [] : String(name).split('/')

    if (!parts.every(allowed)) throw refused()

    return parts
  }
  const repoOf = (repo) => {
    const known = typeof repo === 'string' && plainPart(repo) && !repo.includes('/')

    if (!known || !fs.statSync(path.join(root, repo), { throwIfNoEntry: false })?.isDirectory())
      throw refused()

    return repo
  }
  const inLayers = (parts) =>
    layers
      .map((layer) => path.join(layer, ...parts))
      .filter((full) => fs.lstatSync(full, { throwIfNoEntry: false }))
  /** Where the name is now: the topmost layer that has it, or the copy's own place. */
  const place = (repo, name) => {
    const parts = [repoOf(repo), ...partsOf(name)]

    return inLayers(parts)[0] ?? path.join(root, ...parts)
  }
  /** The file as opened is the one named, inside the copy, with no link anywhere on the way. */
  const text = (full) => {
    let held

    hooks.checking?.(full)
    const fd = fs.openSync(
      full,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
    )

    try {
      hooks.opened?.(full)
      held = fs.fstatSync(fd, { bigint: true })
      if (!held.isFile() || held.nlink > 1n || fs.realpathSync.native(full) !== full)
        throw refused()
      const named = fs.lstatSync(full, { bigint: true })

      if (named.ino !== held.ino || named.dev !== held.dev) throw refused()
      if (held.size > BigInt(MAX_BYTES)) throw new Error('This file is too large to read.')
      const content = fs.readFileSync(fd, 'utf8')

      if (content.includes('\0')) throw new Error('This file is not text.')

      return redact(content)
    } finally {
      fs.closeSync(fd)
    }
  }
  const entries = (full) => {
    if (fs.realpathSync.native(full) !== full) throw refused()

    return fs
      .readdirSync(full, { withFileTypes: true })
      .filter((entry) => plainPart(entry.name) && (entry.isFile() || entry.isDirectory()))
      .sort((a, b) => a.name.localeCompare(b.name))
  }
  /** One folder as the layers show it together. */
  const children = (parts) => {
    const held = inLayers(parts)
    const found = new Map()

    for (const full of held.length ? held : [path.join(root, ...parts)])
      for (const entry of entries(full)) if (!found.has(entry.name)) found.set(entry.name, entry)

    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
  const walk = function* (parts) {
    const full = inLayers(parts)[0] ?? path.join(root, ...parts)

    if (fs.lstatSync(full).isFile()) return yield [parts.slice(1).join('/'), full]
    for (const entry of children(parts)) yield* walk([...parts, entry.name])
  }

  const reads = {
    read_file: ({ repo, path: name, line = 1 }) => {
      const lines = text(place(repo, name)).split('\n')
      const from = Math.max(1, Math.trunc(line) || 1)
      const part = lines
        .slice(from - 1, from + 999)
        .join('\n')
        .slice(0, 100_000)

      return `${part}\n\n(from line ${from} of ${lines.length})`
    },
    list_files: ({ repo, path: name }) =>
      children([repoOf(repo), ...partsOf(name)])
        .slice(0, 2000)
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .join('\n'),
    search_text: ({ repo, text: wanted, path: name }) => {
      if (typeof wanted !== 'string' || !wanted) throw new Error('Say what to look for.')
      const found = []

      for (const [shown, file] of walk([repoOf(repo), ...partsOf(name)])) {
        let lines = []
        try {
          lines = text(file).split('\n')
        } catch {}
        for (const [index, line] of lines.entries())
          if (line.includes(wanted)) found.push(`${shown}:${index + 1}: ${line.slice(0, 300)}`)
        if (found.length >= 200) break
      }

      return found.slice(0, 200).join('\n') || 'Nothing found.'
    },
  }

  return staging
    ? {
        ...reads,
        ...mexericaProjectWrites({
          layers,
          redact,
          repoOf,
          partsOf: (name) => partsOf(name, writablePart),
        }),
      }
    : reads
}

const repo = { type: 'string', description: 'The repository of the project' }
const where = { type: 'string', description: 'Relative to the repository; its top if absent' }
const tool = (name, description, properties, required) => ({
  name,
  description,
  inputSchema: { type: 'object', properties: { repo, ...properties }, required },
  annotations: { readOnlyHint: true, openWorldHint: false },
})

export const PROJECT_TOOLS = [
  tool(
    'read_file',
    'Reads up to 1,000 lines of a text file of the project.',
    { path: where, line: { type: 'integer', description: 'First line to read, from 1' } },
    ['repo', 'path'],
  ),
  tool('list_files', 'Lists one folder of the project.', { path: where }, ['repo']),
  tool(
    'search_text',
    'Finds the lines of the project that contain a text, exactly as written.',
    { text: { type: 'string', minLength: 1 }, path: where },
    ['repo', 'text'],
  ),
]

/** Offered only over a staging folder: nothing is saved until the person confirms it in the app. */
export const WRITE_TOOLS = [
  {
    name: 'write_file',
    description: 'Prepares a new text for one file. The person confirms before it is saved.',
    inputSchema: {
      type: 'object',
      properties: { repo, path: where, content: { type: 'string' } },
      required: ['repo', 'path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description: 'Prepares the replacement of one text that occurs once in a file.',
    inputSchema: {
      type: 'object',
      properties: { repo, path: where, old_text: { type: 'string' }, new_text: { type: 'string' } },
      required: ['repo', 'path', 'old_text', 'new_text'],
    },
  },
]

function serve(folder, redact, saved, staging) {
  const run = mexericaProjectFiles(folder, redact, { saved, staging })
  const tools = staging ? [...PROJECT_TOOLS, ...WRITE_TOOLS] : PROJECT_TOOLS
  const answer = ({ method, params }) => {
    if (method === 'initialize')
      return {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'project', version: '1' },
      }
    if (method === 'tools/list') return { tools }
    if (method !== 'tools/call') return {}
    try {
      if (!Object.hasOwn(run, params.name)) throw new Error(ONLY_PROJECT)

      return { content: [{ type: 'text', text: run[params.name](params.arguments ?? {}) }] }
    } catch (error) {
      // A system error names a path of this computer.
      const message = error.code ? ONLY_PROJECT : error.message

      return { content: [{ type: 'text', text: message }], isError: true }
    }
  }

  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const message = JSON.parse(line)

    if (message.id === undefined) return
    const reply = { jsonrpc: '2.0', id: message.id, result: answer(message) }
    process.stdout.write(`${JSON.stringify(reply)}\n`)
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Written beside this file when the app is built, from the server's own secret rules. Without it
  // nothing is served.
  const { redact } = await import('./secret-rule.mjs')

  serve(process.argv[2], redact, process.argv[3], process.argv[4])
}
