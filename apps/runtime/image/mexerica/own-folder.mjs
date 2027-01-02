// Mexerica: on a computer several people share, the Agent of a person who does not manage it works
// only in that person's folder. The server names the person (MEXERICA_OWN_FOLDER) and this computer
// makes the folder: one the request asks for is never used. The computer's own CLI starts the agent
// held to it (`confine`), so the system answers for every file the agent opens, whatever asked for
// it. With no such CLI the agent does not start.
import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const OWN_FOLDER_ENV = 'MEXERICA_OWN_FOLDER'
/** The CLI that holds an agent, which only the computer's own host names. */
export const CONFINE_CLI_ENV = 'MEXERICA_CONFINE_CLI'
const ATTACHMENTS = '.mexerica-attachments'
const ATTACHMENTS_KEPT_MS = 7 * 24 * 60 * 60 * 1000
const CANNOT = 'This computer cannot keep the Agent in its own folder. Update Mexerica on it.'

export const inOwnFolder = (env) => Boolean(env?.[OWN_FOLDER_ENV])

const hash = (text) => createHash('sha256').update(text).digest('hex')

/** A plain folder of this computer's own; a link in its place is refused. */
function plainFolder(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  if (!lstatSync(path).isDirectory()) throw new Error(CANNOT)
  return realpathSync(path)
}

/** Beside the folder the computer's own Agents share, never inside it. */
function person(env, runtimeEnv) {
  const shared = runtimeEnv.NUPHOS_RUNTIME_WORKSPACE
  if (!shared) throw new Error(CANNOT)
  return join(plainFolder(join(dirname(shared), 'people')), hash(env[OWN_FOLDER_ENV]))
}

/** The one folder the person's Agents work in here. */
export function ownFolder(env, runtimeEnv) {
  const own = person(env, runtimeEnv)
  plainFolder(own)
  return plainFolder(join(own, 'workspace'))
}

// A session remembers the folder it started in, so one started elsewhere starts over here. The note
// is beside the folder, where the agent cannot write it.
const note = (env, runtimeEnv, sessionId) => {
  const notes = join(person(env, runtimeEnv), 'sessions')
  mkdirSync(notes, { recursive: true, mode: 0o700 })
  return join(notes, hash(sessionId))
}
export const startedHere = (env, runtimeEnv, sessionId) =>
  existsSync(note(env, runtimeEnv, sessionId))
export const noteStartedHere = (env, runtimeEnv, sessionId) =>
  writeFileSync(note(env, runtimeEnv, sessionId), '', { mode: 0o600 })

/** A folder inside the conversation's home, made now and with no link on the way to it. */
function homeFolder(home, path) {
  let folder = home
  for (const name of path.split(sep)) {
    folder = join(folder, name)
    if (!existsSync(folder)) mkdirSync(folder, { mode: 0o700 })
    if (!lstatSync(folder).isDirectory()) throw new Error(CANNOT)
  }
  return folder
}

/**
 * How to start `command` held to its folder, or the same when the session asks for no limit. The
 * home is only read, but for the folders the agent keeps its own things in (`keeps`): what this
 * program later writes there, and what it allows here, never goes through a link the agent made.
 * `files` are the few it shares with the computer's other Agents; `config` and `skills` are folders
 * this program made for the session.
 */
export function ownFolderLaunch(
  command,
  env,
  runtimeEnv,
  { keeps, files = [], config, skills } = {},
) {
  if (!inOwnFolder(env)) return { command, env }
  const cli = runtimeEnv[CONFINE_CLI_ENV]
  const home = env.NUPHOS_SESSION_HOME
  if (!cli || !home || !keeps) throw new Error(CANNOT)
  const cwd = ownFolder(env, runtimeEnv)
  const temporary = homeFolder(home, 'tmp')
  const write = [cwd, temporary, ...keeps.map((path) => homeFolder(home, path)), ...files, config]
  // The agent's own program, which the computer may keep beside its other things.
  const program = runtimeEnv.NUPHOS_AGENT_EXECUTABLE
  const read = [home, skills, program && isAbsolute(program) ? program : undefined]
  const allow = (flag, folders) =>
    folders.filter((folder) => folder && existsSync(folder)).flatMap((folder) => [flag, folder])
  return {
    command: [
      cli,
      'confine',
      ...allow('--write', write),
      ...allow('--read', read),
      '--',
      ...command,
    ],
    env: { ...env, TMPDIR: temporary, NUPHOS_RUNTIME_WORKSPACE: cwd },
    cwd,
  }
}

/**
 * Reads a file the agent keeps in its home. From an agent held to its folder, only one that is in
 * that home: the system says which file was opened, whatever links the agent made on the way.
 */
export const agentFileReader = (env) =>
  inOwnFolder(env)
    ? (file, encoding) => {
        const opened = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK)
        try {
          const home = realpathSync(env.NUPHOS_SESSION_HOME) + sep
          if (!readlinkSync(`/proc/self/fd/${String(opened)}`).startsWith(home))
            throw new Error('This file is not one of the conversation’s own.')
          return readFileSync(opened, encoding)
        } finally {
          closeSync(opened)
        }
      }
    : readFileSync

/**
 * OpenCode's sign-in and sessions: one database, which every Agent of the computer's OpenCode uses.
 * Only its files are shared with an agent held to its folder. What else OpenCode keeps beside them,
 * such as Git folders and programs, others would run, so that agent has its own.
 */
export function openCodeDatabase(runtimeHome) {
  const folder = join(runtimeHome, '.local', 'share', 'opencode')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  // SQLite's own two are there before the agent starts: it may not add files to the folder.
  return ['opencode.db', 'opencode.db-wal', 'opencode.db-shm'].map((name) => {
    const file = join(folder, name)
    closeSync(openSync(file, constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600))
    return file
  })
}

/** OpenCode's rule for other folders: refused at once, but for the skills it was given. */
export const ownFolderRule = (home) => ({
  '*': 'deny',
  ...(home ? { [`${join(home, '.agents', 'skills')}/*`]: 'ask' } : {}),
})

/** The prompt with its files copied into the folder: they arrive in the one everybody shares. */
export function withOwnAttachments(prompt, env, runtimeEnv) {
  const arrived = join(runtimeEnv.NUPHOS_RUNTIME_WORKSPACE ?? '', ATTACHMENTS)
  if (!Array.isArray(prompt) || !prompt.some((block) => block?.type === 'resource_link'))
    return prompt
  const kept = plainFolder(join(ownFolder(env, runtimeEnv), ATTACHMENTS))
  for (const name of readdirSync(kept)) {
    const old = lstatSync(join(kept, name), { throwIfNoEntry: false })
    if (old && Date.now() - old.mtimeMs > ATTACHMENTS_KEPT_MS)
      rmSync(join(kept, name), { recursive: true, force: true })
  }
  return prompt.map((block) => {
    if (block?.type !== 'resource_link' || !String(block.uri).startsWith('file:')) return block
    const from = realpathSync(fileURLToPath(block.uri))
    const path = relative(realpathSync(arrived), from)
    if (path.startsWith('..') || path.split(sep).length !== 2 || !statSync(from).isFile())
      throw new Error('This file is not one of the message’s own.')
    const to = join(plainFolder(join(kept, dirname(path))), path.split(sep)[1])
    if (!existsSync(to)) copyFileSync(from, to, constants.COPYFILE_EXCL)
    return { ...block, uri: pathToFileURL(to).href }
  })
}
