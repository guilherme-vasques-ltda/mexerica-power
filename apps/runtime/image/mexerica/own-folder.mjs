// Mexerica: on a computer several people share, the Agent of a person who does not manage it works
// only in its own folder (MEXERICA_OWN_FOLDER, set by the server for the session). The computer's own
// CLI starts the agent held to it (`confine`), so the system answers for every file the agent opens,
// whatever asked for it. With no such CLI the agent does not start.
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

export const OWN_FOLDER_ENV = 'MEXERICA_OWN_FOLDER'
/** The CLI that holds an agent, which only the computer's own host names. */
export const CONFINE_CLI_ENV = 'MEXERICA_CONFINE_CLI'

export const inOwnFolder = (env) => env?.[OWN_FOLDER_ENV] === '1'

/** The folders the agent may change: the work's, the one files arrive in, and its private homes. */
function folders(env, cwd) {
  const shared = env.XDG_DATA_HOME && join(env.XDG_DATA_HOME, 'opencode')
  const all = [cwd, env.NUPHOS_RUNTIME_WORKSPACE, env.NUPHOS_SESSION_HOME, env.XDG_CONFIG_HOME]
  return [...new Set([...all, shared].filter(existsSync).map((folder) => realpathSync(folder)))]
}

/** How to start `command` held to its folders, or the same when the session asks for no limit. */
export function ownFolderLaunch(command, env, cwd, runtimeEnv) {
  if (!inOwnFolder(env)) return { command, env }
  const cli = runtimeEnv[CONFINE_CLI_ENV]
  if (!cli || !env.NUPHOS_SESSION_HOME)
    throw new Error('This computer cannot keep the Agent in its own folder. Update Mexerica on it.')
  const temporary = join(env.NUPHOS_SESSION_HOME, 'tmp')
  mkdirSync(temporary, { recursive: true, mode: 0o700 })
  const write = folders(env, cwd).flatMap((folder) => ['--write', folder])
  return {
    command: [cli, 'confine', ...write, '--', ...command],
    env: { ...env, TMPDIR: temporary },
  }
}

/** OpenCode's rule for other folders: refused at once, instead of asked about and then refused. */
export function ownFolderRule(env) {
  const own = [env.NUPHOS_RUNTIME_WORKSPACE].filter(Boolean)
  return { '*': 'deny', ...Object.fromEntries(own.map((folder) => [`${folder}/*`, 'ask'])) }
}
