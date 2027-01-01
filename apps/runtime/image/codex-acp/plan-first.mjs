// A request whose plan waits for the person's approval runs in Codex's read-only sandbox, with no
// network, whatever mode the runtime starts in or the session asks for later, and never asks to leave
// the sandbox. A tool of a connector still asks, and the server answers: only reading ones run. The
// MCP servers and connected apps of the account are left out: only the servers the session names stay.
// The project's own Codex settings are left out too, in every folder above it, and Codex then skips
// its AGENTS.md: the Agent is told to read it.
// A command that Codex's own rules allow (a `.rules` file of the account or of the project) would run
// outside the sandbox; Codex keeps every command inside while a file may not be read, so the sign-in
// file is closed. On Windows the sandbox that needs no administrator can close no file and does not
// cut the network: there Codex gets no command at all, and reads through `mexericaPlanReader`.
export const mexericaPlanFirst = (meta) =>
  meta?.['ai.nuphos/codex']?.env?.MEXERICA_PLAN_FIRST === '1'

const ASK_FOR_CONNECTORS_ONLY = JSON.stringify({
  granular: {
    sandbox_approval: false,
    rules: false,
    skill_approval: false,
    request_permissions: false,
    mcp_elicitations: true,
  },
})

const PLAN_PROFILE = 'mexerica-plan'
const READ_GUIDANCE =
  'Before you write the plan, read the AGENTS.md of the project, if it has one, and follow it.'
const PLAN_READER = 'mexerica_project'

/** An MCP server that reads one folder and nothing outside it. Runs on its own, from its source. */
export function mexericaPlanReader(folder) {
  const fs = require('node:fs')
  const path = require('node:path')
  const root = fs.realpathSync.native(folder)
  const within = (file) => {
    const inner = path.relative(root, file)

    return inner !== '..' && !inner.startsWith(`..${path.sep}`) && !path.isAbsolute(inner)
  }
  const locate = (name = '.') => {
    const file = path.resolve(root, name)
    // Checked before the disk is touched, so a network address is never opened, and again after links.
    if (within(file)) {
      const real = fs.realpathSync.native(file)

      if (within(real)) return real
    }
    throw new Error('Only the files of this project can be read.')
  }
  const text = (file) => {
    if (fs.statSync(file).size > 2_000_000) throw new Error('This file is too large to read.')
    const content = fs.readFileSync(file, 'utf8')

    if (content.includes('\0')) throw new Error('This file is not text.')

    return content
  }
  const walk = function* (directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name)

      if (entry.isFile()) yield file
      else if (entry.isDirectory() && !['.git', 'node_modules'].includes(entry.name))
        yield* walk(file)
    }
  }
  const shown = (file) => path.relative(root, file).split(path.sep).join('/')
  const run = {
    read_file: ({ path: name, line = 1 }) => {
      const lines = text(locate(name)).split('\n')
      const from = Math.max(1, line)
      const part = lines
        .slice(from - 1, from + 999)
        .join('\n')
        .slice(0, 100_000)

      return `${part}\n\n(from line ${from} of ${lines.length})`
    },
    list_files: ({ path: name }) =>
      fs
        .readdirSync(locate(name), { withFileTypes: true })
        .slice(0, 2000)
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .join('\n'),
    search_text: ({ text: wanted, path: name }) => {
      const found = []

      for (const file of walk(locate(name))) {
        let lines = []
        try {
          lines = text(file).split('\n')
        } catch {}
        for (const [index, line] of lines.entries())
          if (line.includes(wanted))
            found.push(`${shown(file)}:${index + 1}: ${line.slice(0, 300)}`)
        if (found.length >= 200) break
      }

      return found.slice(0, 200).join('\n') || 'Nothing found.'
    },
  }
  const place = {
    type: 'string',
    description: 'Relative to the project; the project itself if absent',
  }
  const tool = (name, description, properties, required = []) => ({
    name,
    description,
    inputSchema: { type: 'object', properties, required },
    annotations: { readOnlyHint: true, openWorldHint: false },
  })
  const tools = [
    tool(
      'read_file',
      'Reads up to 1,000 lines of a text file of the project.',
      {
        path: place,
        line: { type: 'integer', description: 'First line to read, from 1' },
      },
      ['path'],
    ),
    tool('list_files', 'Lists one folder of the project.', { path: place }),
    tool(
      'search_text',
      'Finds the lines of the project that contain a text, exactly as written.',
      {
        text: { type: 'string', minLength: 1 },
        path: place,
      },
      ['text'],
    ),
  ]
  const answer = ({ method, params }) => {
    if (method === 'initialize')
      return {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'project', version: '1' },
        instructions: 'No command runs while the plan waits: read the project with these tools.',
      }
    if (method === 'tools/list') return { tools }
    if (method !== 'tools/call') return {}
    try {
      return { content: [{ type: 'text', text: run[params.name](params.arguments ?? {}) }] }
    } catch (error) {
      return { content: [{ type: 'text', text: error.message }], isError: true }
    }
  }

  require('node:readline')
    .createInterface({ input: process.stdin })
    .on('line', (line) => {
      const message = JSON.parse(line)

      if (message.id === undefined) return
      const reply = { jsonrpc: '2.0', id: message.id, result: answer(message) }
      process.stdout.write(`${JSON.stringify(reply)}\n`)
    })
}

const readerServer = (folder) => ({
  command: process.execPath,
  args: ['-e', `(${mexericaPlanReader})(${JSON.stringify(folder)})`],
  env: process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: '1' } : {},
  required: true,
})

export function mexericaPlanConfig(
  meta,
  config,
  accountServers,
  folder,
  platform = process.platform,
) {
  if (!mexericaPlanFirst(meta)) return config
  const windows = platform === 'win32'
  const named = config.mcp_servers ?? {}

  return {
    ...config,
    developer_instructions: [config.developer_instructions, READ_GUIDANCE]
      .filter(Boolean)
      .join('\n\n'),
    projects: Object.fromEntries(
      Object.keys(config.projects ?? {}).map((root) => [root, { trust_level: 'untrusted' }]),
    ),
    project_root_markers: [],
    default_permissions: PLAN_PROFILE,
    permissions: {
      [PLAN_PROFILE]: {
        filesystem: {
          ':root': 'read',
          ...(!windows && { [`${process.env.CODEX_HOME ?? '~/.codex'}/auth.json`]: 'deny' }),
        },
      },
    },
    features: {
      ...config.features,
      apps: false,
      plugins: false,
      hooks: false,
      ...(windows && { shell_tool: false }),
    },
    mcp_servers: {
      ...Object.fromEntries(
        [...accountServers]
          .filter((name) => !Object.hasOwn(named, name))
          .map((name) => [name, { enabled: false }]),
      ),
      ...named,
      ...(windows && { [PLAN_READER]: readerServer(folder) }),
    },
  }
}

export function patchCodexPlanFirst(source) {
  const config =
    /config: (nuphosCodexSessionConfig\(await this\.createSessionConfig\(.*\), request\._meta\)),/g
  const mode = '      agentMode: AgentMode.getInitialAgentMode(),\n'
  const change = '  applyModeChange(sessionState, value) {\n'
  if (
    source.match(config)?.length !== 3 ||
    source.split(mode).length !== 3 ||
    source.split(change).length !== 2
  )
    throw new Error('Expected the Codex session config and mode handoffs.')

  return source
    .replace(
      config,
      (_, own) =>
        `config: mexericaPlanConfig(request._meta, ${own}, mexericaPlanFirst(request._meta) ? await this.getConfigMcpServerNames() : [], request.cwd),`,
    )
    .replaceAll(
      mode,
      `      mexericaPlanFirst: mexericaPlanFirst(request._meta),\n      agentMode: mexericaPlanFirst(request._meta) ? Object.assign(Object.create(AgentMode.prototype), AgentMode.ReadOnly, { approvalPolicy: ${ASK_FOR_CONNECTORS_ONLY} }) : AgentMode.getInitialAgentMode(),\n`,
    )
    .replace(
      change,
      `${change}    if (sessionState.mexericaPlanFirst) throw RequestError.invalidParams();\n`,
    )
}
