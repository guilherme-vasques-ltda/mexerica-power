// A request whose plan waits for the person's approval runs in Codex's read-only sandbox, with no
// network, whatever mode the runtime starts in or the session asks for later, and never asks to leave
// the sandbox. A tool of a connector still asks, and the server answers: only reading ones run. The
// MCP servers and connected apps of the account are left out: only the servers the session names stay.
// A command that Codex's own rules allow (a `.rules` file of the account or of the project) would run
// outside the sandbox; Codex keeps every command inside while a file may not be read, so the sign-in
// file is closed.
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

export function mexericaPlanConfig(meta, config, accountServers) {
  if (!mexericaPlanFirst(meta)) return config
  const named = config.mcp_servers ?? {}

  return {
    ...config,
    default_permissions: PLAN_PROFILE,
    permissions: {
      [PLAN_PROFILE]: {
        filesystem: {
          ':root': 'read',
          [`${process.env.CODEX_HOME ?? '~/.codex'}/auth.json`]: 'deny',
        },
      },
    },
    features: { ...config.features, apps: false, plugins: false, hooks: false },
    mcp_servers: {
      ...Object.fromEntries(
        [...accountServers]
          .filter((name) => !Object.hasOwn(named, name))
          .map((name) => [name, { enabled: false }]),
      ),
      ...named,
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
        `config: mexericaPlanConfig(request._meta, ${own}, mexericaPlanFirst(request._meta) ? await this.getConfigMcpServerNames(request.cwd) : []),`,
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
