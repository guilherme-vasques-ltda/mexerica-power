// Mexerica (MEP-2716): the only tools of an answer in a project's shared conversation that can see
// files. An MCP server over the project's own copy on the sender's computer: it reads, lists and
// searches the repositories there, never follows a link, never leaves the copy, and covers secrets.
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { pathToFileURL } from 'node:url'

const MAX_BYTES = 2_000_000
const ONLY_PROJECT = 'Only the files of this project can be read.'
/** Never read nor listed, in any letter case: git's own, the engines' settings and key files. */
const CLOSED =
  /^(?:\.git|\.claude|\.codex|\.mcp\.json|\.envrc|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/** A part of a path that no system reads as another name: no stream, short name, tail dot or space. */
export const plainPart = (part) =>
  part !== '' &&
  part !== '.' &&
  part !== '..' &&
  !/[:\\\0]|[. ]$|~\d/.test(part) &&
  !CLOSED.test(part)

export function mexericaProjectFiles(folder, redact, hooks = {}) {
  const root = fs.realpathSync.native(folder)
  const refused = () => new Error(ONLY_PROJECT)
  const partsOf = (name) => {
    const parts = name === undefined || name === '' || name === '.' ? [] : String(name).split('/')

    if (!parts.every(plainPart)) throw refused()

    return parts
  }
  const place = (repo, name) => {
    if (typeof repo !== 'string' || !plainPart(repo) || repo.includes('/')) throw refused()

    return path.join(root, repo, ...partsOf(name))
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
  const walk = function* (full) {
    if (fs.lstatSync(full).isFile()) return yield full
    for (const entry of entries(full)) yield* walk(path.join(full, entry.name))
  }
  const shown = (repo, full) => path.relative(path.join(root, repo), full).split(path.sep).join('/')

  return {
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
      entries(place(repo, name))
        .slice(0, 2000)
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .join('\n'),
    search_text: ({ repo, text: wanted, path: name }) => {
      if (typeof wanted !== 'string' || !wanted) throw new Error('Say what to look for.')
      const found = []

      for (const file of walk(place(repo, name))) {
        let lines = []
        try {
          lines = text(file).split('\n')
        } catch {}
        for (const [index, line] of lines.entries())
          if (line.includes(wanted))
            found.push(`${shown(repo, file)}:${index + 1}: ${line.slice(0, 300)}`)
        if (found.length >= 200) break
      }

      return found.slice(0, 200).join('\n') || 'Nothing found.'
    },
  }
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

function serve(folder, redact) {
  const run = mexericaProjectFiles(folder, redact)
  const answer = ({ method, params }) => {
    if (method === 'initialize')
      return {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'project', version: '1' },
      }
    if (method === 'tools/list') return { tools: PROJECT_TOOLS }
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

  serve(process.argv[2], redact)
}
