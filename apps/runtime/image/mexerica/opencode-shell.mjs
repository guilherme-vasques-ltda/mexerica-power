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

import { join } from 'node:path'

import { configHome, openCodeGlobalRules } from './opencode-config-home.mjs'

export const OPENCODE_SHELL_ENV = 'MEXERICA_OPENCODE_SHELL'

// On a person's computer an Agent has a home of its own. This names the folder of the person's own
// OpenCode configuration, read only for the rules in it and after the ones in the Agent's home.
export const OPENCODE_OWNER_CONFIG_ENV = 'MEXERICA_OPENCODE_OWNER_CONFIG'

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

// What the person wrote in OpenCode's own global configuration. There a later rule takes the place
// of an earlier one, as OpenCode reads it, so "deny everything but src" keeps its exception.
//
// It is written after everything else, agent by agent, and never opens more than the tool had
// without it: a tool with a name of its own gets one rule, the stricter of the two at each resource,
// and what reaches other tools by pattern is only asked about or denied.
const parts = (rule) => (typeof rule === 'string' ? { '*': rule } : rule)
const has = (rule, ...effects) =>
  Object.values(parts(rule)).some((value) => effects.includes(value))
const only = (rule, ...effects) =>
  Object.fromEntries(Object.entries(parts(rule)).filter(([, value]) => effects.includes(value)))
const asking = (rule) =>
  Object.fromEntries(
    Object.entries(parts(rule)).map(([name, value]) => [name, value === 'deny' ? 'deny' : 'ask']),
  )
const single = (rule) => (Object.keys(rule).join() === '*' ? rule['*'] : rule)
const EVERYTHING = /^\*+$/
function layered(...list) {
  const told = {}
  for (const rule of list)
    for (const [name, value] of Object.entries(parts(rule))) {
      const everything = EVERYTHING.test(name)
      // A later rule for everything leaves nothing of the ones before it.
      if (everything) for (const earlier of Object.keys(told)) delete told[earlier]
      last(told, everything ? '*' : name, value)
    }
  return told
}
/** Everything a list of rules says of one tool. */
const toldOf = (entries, tool) =>
  layered(...entries.flatMap(([key, rule]) => (matches(key, tool) ? [rule] : [])))

// What OpenCode's own agents start with, in 1.x and 2.x: rules in a configuration replace it.
const TOOLS = [
  ...['read', 'edit', 'glob', 'grep', 'list', 'lsp', 'webfetch', 'websearch', 'codesearch'],
  ...['bash', 'shell', 'task', 'subagent', 'skill', 'todowrite', 'question', 'plan_enter'],
  ...['plan_exit', 'browser', 'opencode_api', 'execute', 'external_directory', 'doom_loop'],
]
const EXPLORE_TOOLS = ['read', 'glob', 'grep', 'list', 'webfetch', 'websearch', 'bash', 'shell']
const AGENT_DENIALS = {
  build: ['plan_exit', 'browser'],
  plan: ['plan_enter', 'browser', 'opencode_api'],
  general: ['question', 'plan_enter', 'plan_exit', 'browser', 'todowrite'],
}
const OTHER_DENIALS = ['question', 'plan_enter', 'plan_exit', 'browser']
function startsWith(agent, tool) {
  if (tool === 'external_directory') return 'ask'
  if (agent === 'explore') return EXPLORE_TOOLS.includes(tool) ? 'allow' : 'deny'
  if (tool === 'doom_loop') return 'ask'
  if ((AGENT_DENIALS[agent] ?? OTHER_DENIALS).includes(tool)) return 'deny'
  if (tool === 'skill') return { '*': 'allow', browser: 'deny' }
  if (tool === 'task' && agent === 'plan') return { '*': 'allow', general: 'deny' }
  return 'allow'
}

// OpenCode takes one word for these, and refuses a configuration that gives them patterns.
const ONE_WORD = ['doom_loop', 'question', 'todowrite', 'webfetch', 'websearch', 'codesearch']

/** The stricter of what a tool has and what the person says of it, at every resource. */
function stricter(tool, ours, theirs) {
  if (ours['*'] === 'deny' && !has(ours, 'allow', 'ask')) return 'deny'
  if (ONE_WORD.includes(tool)) {
    if (has(ours, 'deny') || theirs['*'] === 'deny') return 'deny'
    return has(ours, 'ask') || has(theirs, 'ask', 'deny') ? 'ask' : 'allow'
  }
  if (!has(theirs, 'ask', 'deny')) return single(ours)
  return single(
    ours['*'] === 'allow' && !has(ours, 'ask')
      ? layered('allow', theirs, only(ours, 'deny'))
      : layered(ours, asking(theirs), only(ours, 'deny')),
  )
}

// Whether a pattern can name a file of secrets in a way the ones added beside it would miss: it
// says part of the name itself (`.env`, `x.*`, `*env*`), or has a `?`.
function namesSecrets(name) {
  const at = name.lastIndexOf('*')
  const [start, end] = [name.slice(0, at), name.slice(at + 1)]
  if (name.includes('?') || /\.env(\.|$)/.test(at < 0 ? name : end)) return true
  if (at < 0) return false
  const said = start.slice(start.lastIndexOf('*') + 1)
  return (
    (end && '.env'.endsWith(end)) ||
    /\.(e|en|env(\..*)?)?$/.test(start) ||
    (start.includes('*') && said !== '' && !said.includes('/'))
  )
}

/** Files of secrets ask wherever a rule lets reading go without asking, as in OpenCode. */
function secretsAsk(rule) {
  const told = {}
  for (const [name, value] of Object.entries(parts(rule))) {
    const secret = namesSecrets(name) && !name.endsWith('.env.example')
    last(told, name, value === 'allow' && secret ? 'ask' : value)
    const at = name.lastIndexOf('*')
    if (value !== 'allow' || secret || at < 0) continue
    const [start, end] = [name.slice(0, at), name.slice(at + 1)]
    last(told, `${start}*.env${end && `*${end}`}`, 'ask')
    if (!end) {
      last(told, `${start}*.env.*`, 'ask')
      last(told, `${start}*.env.example`, 'allow')
    }
  }
  return told
}

const OUR_TOOLS = /^nuphos-/
const PATTERN = /[*?]/

/** Adds to an agent's rules what the person says, `ours` being all it is given without them. */
function withPersonRules(permission, agent, ours, theirs, prefixes) {
  const result = { ...permission }
  // A pattern already used keeps its place; two stars match what one does.
  const add = (key, rule) => {
    if (!Object.keys(parts(rule)).length) return
    // With no star to repeat, what is said later joins what was said before.
    if (key in result && PATTERN.test(key) && !key.includes('*'))
      return last(result, key, single(layered(result[key], rule)))
    let name = key
    while (name in result) name = name.replace('*', '**')
    if (name === key || PATTERN.test(key)) result[name] = single(parts(rule))
  }
  const patterns = theirs.filter(([key]) => PATTERN.test(key))
  const first = patterns.findIndex(([, rule]) => has(rule, 'ask', 'deny'))
  const wide = first < 0 ? [] : patterns.slice(first)
  for (const [key, rule] of wide) {
    const start = key.split(PATTERN)[0]
    if (agent !== 'explore' || prefixes.some((prefix) => start.startsWith(prefix)))
      add(key, asking(rule))
    else {
      // Explore has few tools of its own: only the servers' can be asked about beside them.
      add(key, only(rule, 'deny'))
      if (EVERYTHING.test(key)) for (const prefix of prefixes) add(prefix + '*', asking(rule))
    }
  }
  if (wide.length)
    for (const [key, rule] of ours) if (PATTERN.test(key)) add(key, only(rule, 'deny'))
  // Mexerica's own tools stay when everything is denied; only naming one denies it.
  const naming = theirs.filter(([key]) => !EVERYTHING.test(key))
  if (wide.length)
    for (const [key] of ours)
      if (PATTERN.test(key) && OUR_TOOLS.test(key))
        add(key, stricter(key, toldOf(ours, key), toldOf(naming, key)))
  const named = [...ours, ...theirs].map(([key]) => key).filter((key) => !PATTERN.test(key))
  for (const tool of new Set([...TOOLS, ...named])) {
    const names = SHELL_KEYS.includes(tool) ? SHELL_KEYS : [tool]
    const said = layered(
      ...(OUR_TOOLS.test(tool) ? naming : theirs).flatMap(([key, rule]) =>
        names.some((name) => matches(key, name)) ? [rule] : [],
      ),
    )
    if (!wide.length && !has(said, 'ask', 'deny')) continue
    const rule = stricter(tool, layered(startsWith(agent, tool), toldOf(ours, tool)), said)
    last(result, tool, tool === 'read' ? single(secretsAsk(rule)) : rule)
  }
  return result
}

/** A server's tools start with its name, written as OpenCode does. */
const serverPrefixes = (servers) =>
  servers
    .map((name) => name.replace(/[^\w-]/g, '_') + '_')
    .filter((prefix) => !['nuphos-tools_', 'nuphos-credentials_'].includes(prefix))

function protect(permission, entries, servers, shell, agent) {
  const result = { ...rules(permission) }
  // Normalize names as OpenCode does. Install all server defaults before any
  // exceptions so overlapping server names cannot erase a local restriction.
  const prefixes = serverPrefixes(servers)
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
  otherFolders = undefined,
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
  const person = openCodeGlobalRules(
    [join(configHome(env), 'opencode'), env[OPENCODE_OWNER_CONFIG_ENV]].filter(Boolean),
  )
  for (const [name, agent] of Object.entries(config.agent)) {
    const own = Object.entries(rules(source.agent?.[name]?.permission))
    const permission = protect(agent.permission, [...entries, ...own], servers, shell, name)
    if (searchAsks) askToSearch(permission, [...entries, ...own], isHelper(name, agent))
    agent.permission = withPersonRules(
      permission,
      name,
      [...Object.entries(config.permission), ...Object.entries(permission)],
      [...person.rules, ...(person.agents[name] ?? [])],
      serverPrefixes(servers),
    )
  }
  if (planFirst) {
    config.permission = planFirstRules(config.permission, servers)
    for (const agent of Object.values(config.agent))
      agent.permission = planFirstRules({ ...config.permission, ...agent.permission }, servers)
    // A refused call would otherwise end the turn before the plan is written.
    config.experimental = { ...config.experimental, continue_loop_on_deny: true }
  }
  if (otherFolders && !planFirst)
    for (const holder of [config, ...Object.values(config.agent)])
      last(holder.permission, 'external_directory', otherFolders)
  return { ...policy, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) }
}
