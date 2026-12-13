// Mexerica: OpenCode's own shell is off for a bot unless the person running the runtime turns it
// on with MEXERICA_OPENCODE_SHELL=ask in the agent's environment (openab's [agent.env]). Turned on,
// every command still asks, and the request goes through the app's approval rule like any other
// tool call. A session's environment cannot set this: only the runtime's own does.
//
// The project the bot works in is content from outside, which the model can also write, so its
// OpenCode configuration (opencode.json, .opencode/ with its agents and plugins) is not read.
// OpenCode applies the last permission rule that matches, and an agent's own rules come after the
// global ones: the shell rule is placed last, globally and in every agent's rules, after any
// wildcard such as `*` that would otherwise decide it. On the compatible provider path the
// effective configuration is also checked for the denial.
//
// A plugin runs inside OpenCode and can change any of this: OpenCode 1.x skips every plugin it
// would load from a configuration (OPENCODE_PURE, the variable --pure sets), and the global
// configuration it reads holds none (mexerica/opencode-config-home.mjs).

export const OPENCODE_SHELL_ENV = 'MEXERICA_OPENCODE_SHELL'

// An approval card holds a Mexerica tool call open for up to two minutes, and OpenCode's MCP
// client gives up on a tool call after 60 s unless `experimental.mcp_timeout` says otherwise
// (OpenCode 1.x; 2.x reads it as `mcp.timeout.request`). A longer timeout already set is kept.
export const OPENCODE_MCP_TIMEOUT_MS = 180_000

// OpenCode's built-in agents, whose rules are not in the configuration unless a layer names them.
const BUILT_IN_AGENTS = ['build', 'plan', 'general', 'explore']

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// The shell tool's permission key: `bash` in OpenCode 1.x, `shell` in 2.x.
const SHELL_KEYS = ['bash', 'shell']

function withShellRule(permission, rule) {
  const rules = typeof permission === 'string' ? { '*': permission } : { ...permission }
  for (const key of SHELL_KEYS) {
    delete rules[key]
    rules[key] = rule
  }
  return rules
}

export function openCodeShellPolicy(sessionConfig, runtimeEnv = {}) {
  let config
  try {
    config = JSON.parse(
      sessionConfig.OPENCODE_CONFIG_CONTENT ?? runtimeEnv.OPENCODE_CONFIG_CONTENT ?? '{}',
    )
  } catch {
    config = {}
  }
  if (!isObject(config)) config = {}
  const rule = runtimeEnv[OPENCODE_SHELL_ENV] === 'ask' ? 'ask' : 'deny'
  const agents = isObject(config.agent) ? { ...config.agent } : {}
  for (const name of new Set([...BUILT_IN_AGENTS, ...Object.keys(agents)])) {
    const agent = isObject(agents[name]) ? agents[name] : {}
    agents[name] = { ...agent, permission: withShellRule(agent.permission, rule) }
  }

  const experimental = isObject(config.experimental) ? config.experimental : {}
  const timeout = Number(experimental.mcp_timeout)

  return {
    ...sessionConfig,
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_PURE: '1',
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      ...config,
      experimental: {
        ...experimental,
        mcp_timeout: timeout > OPENCODE_MCP_TIMEOUT_MS ? timeout : OPENCODE_MCP_TIMEOUT_MS,
      },
      agent: agents,
      permission: withShellRule(config.permission, rule),
    }),
  }
}
