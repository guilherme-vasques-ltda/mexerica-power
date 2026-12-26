// Which files of a computer's workspace are the team's to keep. Sign-ins, sessions, caches and
// links never enter a copy. A secret typed into an ordinary document is not detected.
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

/** Left in a restored workspace so an interrupted restore is recognised. Never copied. */
export const RESTORE_MARKER = '.mexerica-restore'

const DIRECTORIES = new Set(
  '.ssh .aws .azure .gnupg .kube .docker .config .local .cache .sessions sessions .terraform.d .npm .bun .cargo .venv node_modules __pycache__'.split(
    ' ',
  ),
)

const FILES = [
  /^\.env($|\.)/,
  /^\.(netrc|npmrc|yarnrc\.yml|pypirc|git-credentials|pgpass|my\.cnf|vault-token)$/,
  /^\.?(credentials|auth|device-credential)\.json$/,
  /^id_(rsa|dsa|ecdsa|ed25519)/,
  /\.(key|pem|p12|pfx|session|cookies)$/,
]

/** Inside an assistant's own folder only what the team wrote is kept. */
const ASSISTANT = /^\.(claude|codex|gemini|opencode|pi|grok|hermes|cursor|agents)$/
const AUTHORED = new Set(['skills', 'agents', 'commands'])

function kept(segments: string[], isDirectory: boolean): boolean {
  const name = segments.at(-1)!.toLowerCase()
  const parent = segments.at(-2)?.toLowerCase()

  if (name === RESTORE_MARKER) return false
  // A repository's and its submodules' settings can carry a token in the remote address.
  const settings = parent === '.git' || segments.includes('modules')

  if (name === 'config' && segments.includes('.git') && settings) return false
  if (parent && ASSISTANT.test(parent))
    return isDirectory ? AUTHORED.has(name) : name.endsWith('.md')
  if (isDirectory) return !DIRECTORIES.has(name)

  return !FILES.some((pattern) => pattern.test(name))
}

/** Relative paths of what is kept and of what was left out, each in a stable order. */
export async function teamFiles(root: string) {
  const files: string[] = []
  const folders: string[] = []
  const excluded: string[] = []
  const walk = async (segments: string[]) => {
    const entries = await readdir(join(root, ...segments), { withFileTypes: true })

    for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name))) {
      const path = [...segments, entry.name]
      const directory = entry.isDirectory()

      if (!(directory || entry.isFile()) || !kept(path, directory)) excluded.push(path.join('/'))
      else if (directory) {
        folders.push(path.join('/'))
        await walk(path)
      } else files.push(path.join('/'))
    }
  }

  await walk([])

  return { files, folders, excluded }
}
