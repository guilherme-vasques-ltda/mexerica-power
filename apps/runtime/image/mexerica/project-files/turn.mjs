// Mexerica (MEP-2716): a toolless turn of a project's shared conversation that may read the
// project. Applied after whatsapp-turn-profile.mjs, only in the Desktop's Claude Code adapter: the
// session keeps that profile (no tool of its own, no setting, memory or server), and this computer,
// never the server, adds one server of ours over the project's own copy it holds. With no copy here
// the turn stays with no tools. The adapter's version mark says this lock exists.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const PROJECT_FILES_ENV = 'MEXERICA_PROJECT_FILES'
/** The request a turn may prepare changes for; without it the turn only reads. */
export const PROJECT_STAGE_ENV = 'MEXERICA_PROJECT_STAGE'
const TOOLS = ['read_file', 'list_files', 'search_text', 'write_file', 'edit_file'].map(
  (name) => `mcp__mexerica_files__${name}`,
)
const mexericaProjectFilesSessions = (globalThis.mexericaProjectFilesSessions ??= new Set())

/**
 * `<team>/<project>`, and nothing that could name another folder. Beside the copy are the changes
 * the person already saved and, for a request that may change files, its own staging folder.
 */
export async function mexericaProjectCopy(wanted, env = process.env, stage = '') {
  const file = env.MEXERICA_PROJECT_FOLDERS_FILE
  const owner = env.MEXERICA_PROJECT_FOLDERS_OWNER

  if (!file || !/^[a-f0-9]{32}$/.test(owner ?? '')) return null
  if (!/^[a-f0-9]{24}\/[a-f0-9-]{24,36}$/.test(wanted ?? '')) return null
  const fs = await import('node:fs/promises')
  const path = await import('node:path')

  try {
    const data = await fs.realpath(path.dirname(file))
    const folder = path.join(data, 'mexerica-project-copies', owner, ...wanted.split('/'))

    if ((await fs.realpath(folder)) !== folder) return null
    const repos = (await fs.readdir(folder, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)

    if (!repos.length) return null
    const own = async (kind, ...more) => {
      const made = path.join(data, kind, owner, ...wanted.split('/'), ...more)

      await fs.mkdir(made, { recursive: true, mode: 0o700 })

      return (await fs.realpath(made)) === made ? made : null
    }
    const saved = await own('mexerica-project-saved')
    const staging = /^[\w-]{1,64}$/.test(stage)
      ? await own('mexerica-project-staging', stage)
      : null

    return saved ? { folder, repos, saved, staging } : null
  } catch {
    return null
  }
}

export async function mexericaProjectFiles(options, sessionId, server) {
  const wanted = options.env?.[PROJECT_FILES_ENV]

  if (options.env?.MEXERICA_TOOLLESS_TURN !== '1' || !wanted) return
  mexericaProjectFilesSessions.add(sessionId)
  const copy = await mexericaProjectCopy(wanted, process.env, options.env[PROJECT_STAGE_ENV])

  if (!copy) return
  options.mcpServers = {
    mexerica_files: {
      type: 'stdio',
      command: process.execPath,
      args: [server, copy.folder, copy.saved, ...(copy.staging ? [copy.staging] : [])],
      env: process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: '1' } : {},
    },
  }
  options.systemPrompt = `${options.systemPrompt}\nThe repositories of the project you can read, by name: ${copy.repos.join(', ')}.`
  // Whatever else the program may come to offer, this computer refuses it at the call.
  options.hooks = {
    ...options.hooks,
    PreToolUse: [
      ...(options.hooks?.PreToolUse ?? []),
      {
        hooks: [
          async ({ tool_name }) =>
            TOOLS.includes(tool_name)
              ? {}
              : {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse',
                    permissionDecision: 'deny',
                    permissionDecisionReason: 'Only the project files can be used here.',
                  },
                },
        ],
      },
    ],
  }
}

/** Each turn starts by saying its tools: one more than ours and the answer stops. */
export function mexericaProjectFilesListed(sessionId, tools) {
  if (!globalThis.mexericaProjectFilesSessions?.has(sessionId)) return
  if ((tools ?? []).some((name) => !TOOLS.includes(name)))
    throw new Error('A project turn has only the project files.')
}

export function patchClaudeProjectFiles(source, server) {
  const query = '        let q, nuphosMcp;\n'
  const init = '                            case "init":\n'

  for (const anchor of [query, init])
    if (source.split(anchor).length !== 2)
      throw new Error(`Expected one ${anchor.trim()} in the Claude adapter.`)
  const patched = source
    .replace(
      query,
      () => `        await mexericaProjectFiles(options, sessionId, ${server});\n${query}`,
    )
    .replace(
      init,
      () =>
        `${init}                                mexericaProjectFilesListed(message.session_id, message.tools);\n`,
    )

  return [
    `const PROJECT_FILES_ENV = ${JSON.stringify(PROJECT_FILES_ENV)};`,
    `const TOOLS = ${JSON.stringify(TOOLS)};`,
    `const PROJECT_STAGE_ENV = ${JSON.stringify(PROJECT_STAGE_ENV)};`,
    'const mexericaProjectFilesSessions = (globalThis.mexericaProjectFilesSessions ??= new Set());',
    ...[mexericaProjectCopy, mexericaProjectFiles, mexericaProjectFilesListed].map(String),
    patched,
  ].join('\n')
}

/** Where the server is in a staged adapter, seen from its `acp-agent.js`. */
const STAGED_SERVER =
  "(await import('node:url')).fileURLToPath(new URL('../../../../mexerica-project-files/server.mjs', import.meta.url))"

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2]

  writeFileSync(target, patchClaudeProjectFiles(readFileSync(target, 'utf8'), STAGED_SERVER))
}
