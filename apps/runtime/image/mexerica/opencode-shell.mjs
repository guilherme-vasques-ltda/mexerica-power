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
const isHelper = (name, agent) =>
  agent.mode ? agent.mode === 'subagent' : ['general', 'explore'].includes(name)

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
    // With 1.x's experiments on, Code Mode would be the only way to the MCP tools, and it is denied.
    OPENCODE_EXPERIMENTAL_CODE_MODE: 'false',
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      ...config,
      // OpenCode 2.x's own automations go on running after the turn, with nobody to approve them;
      // the Agent has Mexerica's. 1.x has none and ignores the key.
      automations: false,
      experimental: {
        ...experimental,
        mcp_timeout: timeout > OPENCODE_MCP_TIMEOUT_MS ? timeout : OPENCODE_MCP_TIMEOUT_MS,
      },
      agent: agents,
      permission: withShellRule(config.permission, rule),
    }),
  }
}

// OpenCode applies the last matching rule, then the agent's own rules. Preserve
// local denials in both layers, including resource patterns such as "deploy *".
const action = (value) => ['allow', 'ask', 'deny'].includes(value)
function rules(value) {
  if (value === undefined) return {}
  if (action(value)) return { '*': value }
  if (
    !isObject(value) ||
    Object.values(value).some(
      (rule) => !action(rule) && !(isObject(rule) && Object.values(rule).every(action)),
    )
  )
    throw new Error('Invalid OpenCode permission configuration.')
  return value
}

function matches(pattern, tool) {
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('?', '.')
    .replace(/ \.\*$/, '( .*)?')
  return new RegExp(`^${source}$`, 's').test(tool)
}

function restricted(entries, fallback = 'ask') {
  const denied = new Set()
  for (const [, rule] of entries) {
    if (rule === 'deny') return 'deny'
    if (isObject(rule)) {
      for (const [resource, effect] of Object.entries(rule))
        if (effect === 'deny') denied.add(resource)
    }
  }
  if (denied.has('*')) return 'deny'
  if (!denied.size) return fallback
  return Object.fromEntries([['*', fallback], ...Array.from(denied, (name) => [name, 'deny'])])
}

function last(map, key, value) {
  delete map[key]
  map[key] = value
}

// OpenCode's own web search asks nobody (search-asks.mjs). A helper's question never reaches the server,
// so a helper has no such search, asks before it starts, and starts no helpers of its own.
function askToSearch(result, entries, helper) {
  const own = (tool) => entries.filter(([key]) => matches(key, tool))
  last(result, 'websearch', helper ? 'deny' : restricted(own('websearch')))
  last(result, 'task', helper ? 'deny' : restricted(own('task')))
}

function protect(permission, entries, servers, shell, agent) {
  const result = { ...rules(permission) }
  // Normalize names as OpenCode does. Install all server defaults before any
  // exceptions so overlapping server names cannot erase a local restriction.
  const prefixes = servers
    .map((name) => name.replace(/[^\w-]/g, '_') + '_')
    .filter((prefix) => !['nuphos-tools_', 'nuphos-credentials_'].includes(prefix))
  const defaults = entries.filter(([key]) => /^\*+$/.test(key))
  for (const prefix of prefixes) last(result, prefix + '*', restricted(defaults))
  const affected = new Set(
    entries
      .map(([key]) => key)
      .filter((key) => {
        const start = key.split(/[*?]/)[0]
        return (
          !/^\*+$/.test(key) &&
          prefixes.some(
            (prefix) => start.startsWith(prefix) || (/[*?]/.test(key) && prefix.startsWith(start)),
          )
        )
      }),
  )
  for (const key of affected) {
    const decision = restricted(
      entries.filter(([pattern]) => pattern === key || matches(pattern, key)),
    )
    // Only replay denials. A server default already converts any earlier allow to ask.
    if (decision === 'ask') continue
    if (isObject(decision) && !prefixes.some((prefix) => key === prefix + '*')) delete decision['*']
    last(result, key, decision)
  }
  for (const tool of ['edit', 'webfetch', ...SHELL_KEYS]) {
    const isShell = SHELL_KEYS.includes(tool)
    const blocked =
      (isShell && shell === 'deny') || (tool === 'edit' && ['plan', 'explore'].includes(agent))
    const targets = isShell ? SHELL_KEYS : [tool]
    last(
      result,
      tool,
      blocked
        ? 'deny'
        : restricted(entries.filter(([key]) => targets.some((name) => matches(key, name)))),
    )
  }
  // OpenCode 2.x's tools to open, message or change other sessions, the person's own included: what
  // starts there goes on outside this conversation, where nobody would see its requests.
  last(result, 'opencode_session_*', 'deny')
  // OpenCode 2.x's Code Mode runs the other tools from a script and asks about each of them as
  // `execute`, without saying which. Denied, 2.x declares every tool itself, asked about by name.
  last(result, 'execute', 'deny')
  return result
}

// A request whose plan waits for the person's approval: only OpenCode's own reads, and the session's
// own servers, which the app answers for. What was already denied to a read stays denied.
const planFirstRules = (permission, servers) => ({
  '*': 'deny',
  ...Object.fromEntries(
    ['read', 'glob', 'grep', 'list'].map((name) => [name, permission[name] ?? 'allow']),
  ),
  external_directory: 'deny',
  ...Object.fromEntries(servers.map((name) => [`${name.replace(/[^\w-]/g, '_')}_*`, 'ask'])),
})

export function openCodeSessionPolicy(
  session,
  env,
  servers = [],
  searchAsks = false,
  planFirst = false,
) {
  let source
  try {
    source = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}')
  } catch {
    throw new Error('Unreadable OpenCode configuration.')
  }
  if (!isObject(source) || (source.agent !== undefined && !isObject(source.agent)))
    throw new Error('Invalid OpenCode configuration.')
  const policy = openCodeShellPolicy(session, env)
  const config = JSON.parse(policy.OPENCODE_CONFIG_CONTENT)
  const entries = Object.entries(rules(source.permission))
  const shell = env[OPENCODE_SHELL_ENV] === 'ask' ? 'ask' : 'deny'
  config.permission = protect(config.permission, entries, servers, shell)
  if (searchAsks) askToSearch(config.permission, entries)
  for (const [name, agent] of Object.entries(config.agent)) {
    const own = Object.entries(rules(source.agent?.[name]?.permission))
    agent.permission = protect(agent.permission, [...entries, ...own], servers, shell, name)
    if (searchAsks) askToSearch(agent.permission, [...entries, ...own], isHelper(name, agent))
  }
  if (planFirst) {
    config.permission = planFirstRules(config.permission, servers)
    for (const agent of Object.values(config.agent))
      agent.permission = planFirstRules({ ...config.permission, ...agent.permission }, servers)
    // A refused call would otherwise end the turn before the plan is written.
    config.experimental = { ...config.experimental, continue_loop_on_deny: true }
  }
  return { ...policy, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) }
}
